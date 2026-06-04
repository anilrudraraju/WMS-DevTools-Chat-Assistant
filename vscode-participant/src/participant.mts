import * as vscode from 'vscode';
import { buildAssistantContext, selectCopilotModel } from './mcpClient.mjs';
import { loadSession, saveTurn, SESSION_HISTORY_LIMIT } from './sessionStore.mjs';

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

    const messages = [
      vscode.LanguageModelChatMessage.User([
        assistantContext.systemPrompt,
        '',
        '[RESPONSE STYLE]',
        '- Keep answers concise and practical.',
        '- When answering documentation questions, prefer the exact SSD terms from the documentation.',
        '- If the docs do not contain enough information, say that plainly.',
        '',
        `User: ${prompt}`
      ].join('\n'))
    ];

    logStep(startedAt, 'sending request to Copilot');
    const response = await model.sendRequest(messages, {}, token);
    logStep(startedAt, 'Copilot request accepted, waiting for text');
    let assistantText = '';
    let sawFirstFragment = false;
    for await (const fragment of response.text) {
      if (!sawFirstFragment) {
        sawFirstFragment = true;
        logStep(startedAt, 'first Copilot text fragment received');
      }
      assistantText += fragment;
      stream.markdown(fragment);
    }
    logStep(startedAt, `Copilot response complete: ${assistantText.length} chars`);

    await saveTurn(context, { role: 'user', content: prompt });
    await saveTurn(context, { role: 'assistant', content: assistantText });
    logStep(startedAt, 'session saved');
  };
}

function logStep(startedAt: number, message: string) {
  console.log(`[WMS DevTools] +${Date.now() - startedAt}ms ${message}`);
}
