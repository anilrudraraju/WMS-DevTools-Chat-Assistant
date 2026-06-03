import * as vscode from 'vscode';
import { selectCopilotModel } from './mcpClient.mts';
import { loadSession, saveTurn, SESSION_HISTORY_LIMIT } from './sessionStore.mts';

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
    const messages = [
      vscode.LanguageModelChatMessage.User([
        'You are the WMS DevTools assistant for SQL Service Designer.',
        'Phase 1 is read-only. Do not write files or run SSD/Git commands.',
        'Keep answers concise and practical.',
        '',
        'Recent conversation:',
        JSON.stringify(history.slice(-SESSION_HISTORY_LIMIT)),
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
