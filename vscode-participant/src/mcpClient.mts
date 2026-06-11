import * as vscode from 'vscode';
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import path from 'node:path';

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

export async function buildAssistantContext(input: {
  prompt: string;
  sessionHistory: unknown[];
}): Promise<{ skill: string; systemPrompt: string }> {
  console.log('[WMS DevTools] MCP build_assistant_context call starting');
  const result = await callMcpTool('build_assistant_context', input);
  console.log('[WMS DevTools] MCP build_assistant_context call returned');

  if (!isAssistantContext(result)) {
    throw new Error('MCP server returned an invalid assistant context.');
  }

  return result;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema?: object;
  confirmationRequired?: boolean;
}

export async function listMcpTools(): Promise<McpToolDefinition[]> {
  const session = startMcpSession();
  try {
    await session.initialize();
    return session.listTools();
  } finally {
    session.dispose();
  }
}

export async function callMcpTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const session = startMcpSession();
  try {
    await session.initialize();
    return session.callTool(name, args);
  } finally {
    session.dispose();
  }
}

export function startMcpSession() {
  const workspaceRoot = getWorkspaceRoot();
  const serverPath = path.join(workspaceRoot, 'mcp-server', 'src', 'index.mts');
  console.log(`[WMS DevTools] Starting MCP server: ${serverPath}`);
  const child = spawn('node', ['--experimental-strip-types', serverPath, 'serve'], {
    cwd: workspaceRoot,
    env: {
      ...process.env,
      WMS_WORKSPACE_ROOT: workspaceRoot
    },
    stdio: ['pipe', 'pipe', 'pipe']
  }) as ChildProcessWithoutNullStreams;

  const client = new JsonRpcStdioClient(child);
  let initialized = false;

  return {
    async initialize() {
      if (initialized) return;
      console.log('[WMS DevTools] MCP initialize request');
      await client.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'wms-devtools-chat-participant', version: '0.1.0' }
      });
      console.log('[WMS DevTools] MCP initialized');
      client.notify('notifications/initialized', {});
      initialized = true;
    },
    async listTools(): Promise<McpToolDefinition[]> {
      console.log('[WMS DevTools] MCP tools/list request');
      const response = await client.request('tools/list', {});
      console.log('[WMS DevTools] MCP tools/list response');
      return parseToolsListResponse(response);
    },
    async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
      console.log(`[WMS DevTools] MCP tool call request: ${name}`);
      const response = await client.request('tools/call', {
        name,
        arguments: args
      });
      console.log(`[WMS DevTools] MCP tool call response: ${name}`);
      return parseToolResponse(response);
    },
    dispose() {
      console.log('[WMS DevTools] Stopping MCP server');
      child.kill();
    }
  };
}

function getWorkspaceRoot() {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) {
    throw new Error('Open the WMS DevTools workspace before using @wms.');
  }

  return workspaceFolder.uri.fsPath;
}

function parseToolResponse(response: unknown) {
  const content = (response as { content?: unknown[] }).content;
  const first = content?.[0] as { type?: string; text?: string } | undefined;

  if (first?.type !== 'text' || typeof first.text !== 'string') {
    throw new Error('MCP tool did not return text content.');
  }

  return JSON.parse(first.text);
}

function parseToolsListResponse(response: unknown): McpToolDefinition[] {
  const tools = (response as { tools?: unknown }).tools;
  if (!Array.isArray(tools)) {
    throw new Error('MCP tools/list returned an invalid response.');
  }

  return tools.map((tool) => {
    const record = tool as {
      name?: unknown;
      description?: unknown;
      inputSchema?: unknown;
      confirmationRequired?: unknown;
    };
    if (typeof record.name !== 'string' || typeof record.description !== 'string') {
      throw new Error('MCP tools/list returned an invalid tool definition.');
    }
    return {
      name: record.name,
      description: record.description,
      inputSchema: record.inputSchema && typeof record.inputSchema === 'object'
        ? record.inputSchema as object
        : undefined,
      confirmationRequired: Boolean(record.confirmationRequired)
    };
  });
}

function isAssistantContext(value: unknown): value is { skill: string; systemPrompt: string } {
  return Boolean(
    value &&
    typeof value === 'object' &&
    typeof (value as { skill?: unknown }).skill === 'string' &&
    typeof (value as { systemPrompt?: unknown }).systemPrompt === 'string'
  );
}

class JsonRpcStdioClient {
  private buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }>();

  constructor(private child: ChildProcessWithoutNullStreams) {
    child.stdout.on('data', (chunk: Buffer) => this.read(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim();
      if (text) console.warn(`[WMS DevTools] MCP stderr: ${text}`);
    });
    child.on('error', (error) => this.rejectAll(error));
    child.on('exit', (code) => {
      if (this.pending.size > 0) {
        this.rejectAll(new Error(`MCP server exited before responding. Exit code: ${code}`));
      }
    });
  }

  request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    const message = { jsonrpc: '2.0', id, method, params };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for MCP method: ${method}`));
      }, 10000);

      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        }
      });
      this.write(message);
    });
  }

  notify(method: string, params: unknown) {
    this.write({ jsonrpc: '2.0', method, params });
  }

  private read(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (true) {
      const parsed = readFrame(this.buffer);
      if (!parsed) break;
      this.buffer = parsed.remaining;
      this.handleMessage(parsed.message);
    }
  }

  private handleMessage(message: unknown) {
    const id = (message as { id?: unknown }).id;
    if (typeof id !== 'number') return;

    const pending = this.pending.get(id);
    if (!pending) return;

    this.pending.delete(id);
    const error = (message as { error?: { message?: string } }).error;
    if (error) {
      pending.reject(new Error(error.message ?? 'Unknown MCP error.'));
      return;
    }

    pending.resolve((message as { result?: unknown }).result);
  }

  private write(message: unknown) {
    const body = JSON.stringify(message);
    this.child.stdin.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
  }

  private rejectAll(error: Error) {
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
  }
}

function readFrame(buffer: Buffer<ArrayBufferLike>) {
  const headerEnd = buffer.indexOf('\r\n\r\n');
  if (headerEnd === -1) return null;

  const header = buffer.subarray(0, headerEnd).toString('utf8');
  const match = header.match(/Content-Length:\s*(\d+)/i);
  if (!match) throw new Error('Missing Content-Length header from MCP server.');

  const messageStart = headerEnd + 4;
  const messageEnd = messageStart + Number(match[1]);
  if (buffer.length < messageEnd) return null;

  return {
    message: JSON.parse(buffer.subarray(messageStart, messageEnd).toString('utf8')),
    remaining: buffer.subarray(messageEnd)
  };
}
