import * as vscode from 'vscode';
import { buildAssistantContext, selectCopilotModel } from './mcpClient.mjs';
import { loadSession, saveTurn, SESSION_HISTORY_LIMIT } from './sessionStore.mjs';
import { runWmsAgentLoop } from './agentLoop.mjs';

export function createWmsParticipantHandler(context: vscode.ExtensionContext): vscode.ChatRequestHandler {
  return async (request, _chatContext, stream, token) => {
    const startedAt = Date.now();
    const prompt = request.prompt.trim();
    logStep(startedAt, `request received: ${prompt}`);

    if (prompt === '/clear') {
      await context.workspaceState.update('wms.history', []);
      stream.markdown('Session history cleared.');
      logStep(startedAt, 'session cleared');
      return;
    }

    logStep(startedAt, 'selecting Copilot model');
    const model = await selectCopilotModel();
    if (!model) {
      logStep(startedAt, 'no Copilot model available');
      stream.markdown('I cannot access a Copilot chat model in this environment. Please confirm Copilot Chat is enabled for this Codespace.');
      return;
    }
    logStep(startedAt, 'Copilot model selected');

    const history = await loadSession(context);
    logStep(startedAt, `loaded session history: ${history.length} messages`);
    let assistantContext: { skill: string; systemPrompt: string };
    try {
      stream.progress('Loading SQL Service Designer context...');
      logStep(startedAt, 'building MCP assistant context');
      assistantContext = await buildAssistantContext({
        prompt,
        sessionHistory: history.slice(-SESSION_HISTORY_LIMIT)
      });
      logStep(startedAt, `MCP assistant context ready: ${assistantContext.skill}`);
    } catch (error) {
      logStep(startedAt, `MCP assistant context failed: ${(error as Error).message}`);
      stream.markdown(`I could not load the SQL Service Designer documentation context yet: ${(error as Error).message}`);
      return;
    }

    logStep(startedAt, 'starting Copilot MCP tool loop');
    stream.progress('Starting Copilot tool loop...');
    const assistantText = await runWmsAgentLoop({
      model,
      prompt,
      systemPrompt: assistantContext.systemPrompt,
      stream,
      token,
      log: (message) => logStep(startedAt, message)
    });
    logStep(startedAt, `Copilot response complete: ${assistantText.length} chars`);

    await saveTurn(context, { role: 'user', content: prompt });
    await saveTurn(context, { role: 'assistant', content: assistantText });
    logStep(startedAt, 'session saved');
  };
}

function logStep(startedAt: number, message: string) {
  console.log(`[WMS DevTools] +${Date.now() - startedAt}ms ${message}`);
}
