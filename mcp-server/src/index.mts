import { createBridgeClient } from './ipc/bridgeClient.mts';
import { createToolRegistry } from './tools/registry.mts';
import { startStdioMcpServer } from './mcp/stdioServer.mts';

const command = process.argv[2] ?? 'help';
const workspaceRoot = process.env.WMS_WORKSPACE_ROOT ?? process.cwd();
const bridge = createBridgeClient();
const registry = createToolRegistry({ workspaceRoot, bridge });

if (command === 'list-tools') {
  console.log(JSON.stringify(registry.listTools(), null, 2));
} else if (command === 'serve') {
  startStdioMcpServer({ registry, bridge });
} else {
  console.log('WMS DevTools MCP Server');
  console.log('Commands:');
  console.log('  list-tools  Print Phase 1 read-only tools');
  console.log('  serve       Start stdio MCP server');
}
