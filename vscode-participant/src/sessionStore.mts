import * as vscode from 'vscode';

const SESSION_KEY = 'wms.history';
export const SESSION_HISTORY_LIMIT = 20;

export async function loadSession(context: vscode.ExtensionContext) {
  return context.workspaceState.get<{ role: string; content: string }[]>(SESSION_KEY, []);
}

export async function saveTurn(context: vscode.ExtensionContext, message: { role: string; content: string }) {
  const history = await loadSession(context);
  await context.workspaceState.update(SESSION_KEY, [...history, message].slice(-SESSION_HISTORY_LIMIT));
}

export async function clearSession(context: vscode.ExtensionContext) {
  await context.workspaceState.update(SESSION_KEY, []);
}
