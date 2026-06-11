import * as vscode from 'vscode';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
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

  const transport = new StdioClientTransport({
    command: 'node',
    args: ['--experimental-strip-types', serverPath, 'serve'],
    cwd: workspaceRoot,
    env: {
      ...process.env,
      WMS_WORKSPACE_ROOT: workspaceRoot
    } as Record<string, string>
  });

  const client = new Client({
    name: 'wms-devtools-chat-participant',
    version: '0.1.0'
  });
  let initialized = false;

  return {
    async initialize() {
      if (initialized) return;
      console.log('[WMS DevTools] MCP initialize request');
      await client.connect(transport);
      console.log('[WMS DevTools] MCP initialized');
      initialized = true;
    },
    async listTools(): Promise<McpToolDefinition[]> {
      console.log('[WMS DevTools] MCP tools/list request');
      const response = await client.listTools();
      console.log('[WMS DevTools] MCP tools/list response');
      return parseToolsListResponse(response);
    },
    async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
      console.log(`[WMS DevTools] MCP tool call request: ${name}`);
      const response = await client.callTool({
        name,
        arguments: args
      });
      console.log(`[WMS DevTools] MCP tool call response: ${name}`);
      return parseToolResponse(response);
    },
    dispose() {
      console.log('[WMS DevTools] Stopping MCP server');
      void client.close();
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

  try {
    return JSON.parse(first.text);
  } catch (error) {
    console.error('[WMS RAW LEN]', first.text.length, '[WMS RAW]', JSON.stringify(first.text));
    return {
      error: 'INVALID_TOOL_RESULT',
      message: 'MCP tool returned text that was not valid JSON.',
      rawText: first.text,
      parseError: error instanceof Error ? error.message : String(error)
    };
  }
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
