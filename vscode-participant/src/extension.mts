import * as vscode from 'vscode';
import { startIpcServer } from './ipcServer.mts';
import { createWmsParticipantHandler } from './participant.mts';
import { clearSession } from './sessionStore.mts';

export async function activate(context: vscode.ExtensionContext) {
  const participant = vscode.chat.createChatParticipant('wms', createWmsParticipantHandler(context));
  participant.iconPath = new vscode.ThemeIcon('database');

  const ipcServer = await startIpcServer();

  context.subscriptions.push(
    participant,
    ipcServer,
    vscode.commands.registerCommand('wmsDevTools.clearSession', async () => {
      await clearSession(context);
      vscode.window.showInformationMessage('WMS DevTools session history cleared.');
    })
  );
}

export function deactivate() {}
