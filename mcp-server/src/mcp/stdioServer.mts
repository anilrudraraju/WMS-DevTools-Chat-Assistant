import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

interface RegistryTool {
  name: string;
  description: string;
  inputSchema: unknown;
  confirmationRequired: boolean;
}

interface Registry {
  listTools(): RegistryTool[];
  callTool(name: string, input?: Record<string, unknown>): Promise<unknown>;
}

export async function startStdioMcpServer({ registry }: { registry: Registry }) {
  const server = new McpServer({
    name: 'wms-devtools-chat-assistant',
    version: '0.1.0'
  });

  for (const tool of registry.listTools()) {
    server.tool(
      tool.name,
      tool.description,
      inputSchemaToZodShape(tool.inputSchema),
      async (args) => {
        const result = await registry.callTool(tool.name, args);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2)
            }
          ]
        };
      }
    );
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function inputSchemaToZodShape(inputSchema: unknown): Record<string, z.ZodTypeAny> {
  if (!inputSchema || typeof inputSchema !== 'object') {
    return {};
  }

  const properties = (inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const [key, schema] of Object.entries(properties)) {
    const type = (schema as { type?: string }).type;

    if (type === 'boolean') {
      shape[key] = z.boolean().optional();
    } else if (type === 'number') {
      shape[key] = z.number().optional();
    } else if (type === 'array') {
      shape[key] = z.array(z.unknown()).optional();
    } else {
      shape[key] = z.string().optional();
    }
  }

  return shape;
}
