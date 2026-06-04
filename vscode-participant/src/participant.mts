import * as vscode from 'vscode';
import { buildAssistantContext, selectCopilotModel } from './mcpClient.mjs';
import { loadSession, saveTurn, SESSION_HISTORY_LIMIT } from './sessionStore.mjs';

export function createWmsParticipantHandler(context: vscode.ExtensionContext): vscode.ChatRequestHandler {
  return async (request, _chatContext, stream, token) => {
    const prompt = request.prompt.trim();

    if (prompt === '/clear') {
      await context.workspaceState.update('wms.history', []);
      stream.markdown('Session history cleared.');
      return;
    }

    const model = await selectCopilotModel();
    if (!model) {
      stream.markdown('I cannot access a Copilot chat model in this environment. Please confirm Copilot Chat is enabled for this Codespace.');
      return;
    }

    const history = await loadSession(context);
    let assistantContext: { skill: string; systemPrompt: string };
    try {
      assistantContext = await buildAssistantContext({
        prompt,
        sessionHistory: history.slice(-SESSION_HISTORY_LIMIT)
      });
    } catch (error) {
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

    const response = await model.sendRequest(messages, {}, token);
    let assistantText = '';
    for await (const fragment of response.text) {
      assistantText += fragment;
      stream.markdown(fragment);
    }

    await saveTurn(context, { role: 'user', content: prompt });
    await saveTurn(context, { role: 'assistant', content: assistantText });
  };
}
