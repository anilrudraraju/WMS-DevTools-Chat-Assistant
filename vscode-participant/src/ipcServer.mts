import http from 'node:http';
import * as vscode from 'vscode';

const ALLOWED_COMMANDS = new Set(['mssql.getConnections', 'mssql.runQuery']);

export async function startIpcServer(): Promise<vscode.Disposable> {
  const server = http.createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/ping') {
      sendJson(response, 200, { ok: true });
      return;
    }

    if (request.method === 'POST' && request.url === '/execute') {
      const body = await readBody(request);
      const payload = JSON.parse(body || '{}') as { command?: string; args?: unknown[] };
      if (!payload.command || !ALLOWED_COMMANDS.has(payload.command)) {
        sendJson(response, 403, { error: 'FORBIDDEN_COMMAND' });
        return;
      }

      try {
        const result = await vscode.commands.executeCommand(payload.command, ...(payload.args ?? []));
        sendJson(response, 200, { result });
      } catch (error) {
        sendJson(response, 200, {
          error: 'NO_CONNECTION',
          message: error instanceof Error ? error.message : 'MSSQL command failed.'
        });
      }
      return;
    }

    sendJson(response, 404, { error: 'NOT_FOUND' });
  });

  await new Promise<void>((resolve) => server.listen(47291, '127.0.0.1', resolve));
  return new vscode.Disposable(() => server.close());
}

function readBody(request: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => { data += chunk; });
    request.on('end', () => resolve(data));
    request.on('error', reject);
  });
}

function sendJson(response: http.ServerResponse, statusCode: number, body: unknown) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}
