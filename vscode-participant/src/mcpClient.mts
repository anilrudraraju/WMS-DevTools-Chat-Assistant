import * as vscode from 'vscode';

export async function selectCopilotModel(): Promise<vscode.LanguageModelChat | undefined> {
  const preferred = await vscode.lm.selectChatModels({
    vendor: 'copilot',
    family: 'gpt-4o'
  });
  if (preferred[0]) {
    return preferred[0];
  }

  const fallback = await vscode.lm.selectChatModels({ vendor: 'copilot' });
  return fallback[0];
}
