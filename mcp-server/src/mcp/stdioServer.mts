import type { BridgeClient } from '../ipc/bridgeClient.mts';

interface Registry {
  listTools(): unknown[];
  callTool(name: string, input?: Record<string, unknown>): Promise<unknown>;
}

export function startStdioMcpServer({ registry, bridge }: { registry: Registry; bridge: BridgeClient }) {
  let buffer = Buffer.alloc(0);

  bridge.waitUntilReady().catch(() => undefined);

  process.stdin.on('data', async (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const parsed = readFrame(buffer);
      if (!parsed) break;
      buffer = parsed.remaining;
      const response = await handleMessage(parsed.message, registry, bridge);
      if (response) writeFrame(response);
    }
  });
}

async function handleMessage(message: any, registry: Registry, bridge: BridgeClient) {
  try {
    if (message.method === 'initialize') {
      await bridge.waitUntilReady();
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'wms-devtools-chat-assistant', version: '0.1.0' }
        }
      };
    }

    if (message.method === 'notifications/initialized') return null;

    if (message.method === 'tools/list') {
      return { jsonrpc: '2.0', id: message.id, result: { tools: registry.listTools() } };
    }

    if (message.method === 'tools/call') {
      const { name, arguments: args = {} } = message.params ?? {};
      const result = await registry.callTool(name, args);
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
      };
    }

    return errorResponse(message.id, -32601, `Method not found: ${message.method}`);
  } catch (error) {
    return errorResponse(message.id, -32000, (error as Error).message);
  }
}

function readFrame(buffer: Buffer) {
  const headerEnd = buffer.indexOf('\r\n\r\n');
  if (headerEnd === -1) return null;
  const header = buffer.subarray(0, headerEnd).toString('utf8');
  const match = header.match(/Content-Length:\s*(\d+)/i);
  if (!match) throw new Error('Missing Content-Length header.');
  const messageStart = headerEnd + 4;
  const messageEnd = messageStart + Number(match[1]);
  if (buffer.length < messageEnd) return null;
  return {
    message: JSON.parse(buffer.subarray(messageStart, messageEnd).toString('utf8')),
    remaining: buffer.subarray(messageEnd)
  };
}

function writeFrame(message: unknown) {
  const body = JSON.stringify(message);
  process.stdout.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
}

function errorResponse(id: unknown, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}
