import http from 'node:http';
import * as vscode from 'vscode';

const ALLOWED_COMMANDS = new Set(['mssql.getConnections', 'mssql.runQuery']);
const IPC_HOST = '127.0.0.1';
const IPC_PORT = 47291;

export async function startIpcServer(): Promise<vscode.Disposable> {
  const server = createServer();

  try {
    await listen(server);
    console.log(`[WMS DevTools] IPC bridge listening on ${IPC_HOST}:${IPC_PORT}`);
    return new vscode.Disposable(() => server.close());
  } catch (error) {
    if ((error as { code?: string }).code !== 'EADDRINUSE') {
      throw error;
    }

    if (await pingExistingBridge()) {
      console.warn(`[WMS DevTools] IPC bridge already running on ${IPC_HOST}:${IPC_PORT}; reusing it.`);
      return new vscode.Disposable(() => undefined);
    }

    throw new Error(
      `WMS DevTools IPC port ${IPC_PORT} is already in use by another process. ` +
      `Stop that process or run: lsof -ti :${IPC_PORT} | xargs -r kill -9`
    );
  }
}

function createServer() {
  return http.createServer(async (request, response) => {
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
}

function listen(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(IPC_PORT, IPC_HOST, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

async function pingExistingBridge(): Promise<boolean> {
  return new Promise((resolve) => {
    const request = http.get({
      host: IPC_HOST,
      port: IPC_PORT,
      path: '/ping',
      timeout: 1000
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        try {
          const parsed = JSON.parse(body) as { ok?: unknown };
          resolve(response.statusCode === 200 && parsed.ok === true);
        } catch {
          resolve(false);
        }
      });
    });

    request.on('error', () => resolve(false));
    request.on('timeout', () => {
      request.destroy();
      resolve(false);
    });
  });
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
