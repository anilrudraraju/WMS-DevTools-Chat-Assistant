import type { BridgeClient } from '../ipc/bridgeClient.mts';
import { listStoredProcedures, listTablesAndViews } from './introspection.mts';
import { readWorkspaceFiles } from './fileSystem.mts';
import { readDatabaseFolder } from './changelog.mts';
import { buildAssistantContext } from './context.mts';
import { planApiFromSqlObject } from './apiPlanner.mts';
import { createApiFromSqlObject, writeYamlFile } from './apiGenerator.mts';

interface RegistryOptions {
  workspaceRoot: string;
  bridge: BridgeClient;
}

export function createToolRegistry(options: RegistryOptions) {
  const tools = new Map<string, {
    name: string;
    description: string;
    inputSchema: unknown;
    confirmationRequired: boolean;
    handler: (input: Record<string, unknown>) => Promise<unknown>;
  }>();

  const register = (tool: (typeof tools extends Map<string, infer T> ? T : never)) => tools.set(tool.name, tool);

  register({
    name: 'list_stored_procedures',
    description: 'Return stored procedures in the working database with parameters and types.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    confirmationRequired: false,
    handler: async () => listStoredProcedures(options.bridge)
  });

  register({
    name: 'list_tables_and_views',
    description: 'Return tables and views in the working database with columns and types.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    confirmationRequired: false,
    handler: async () => listTablesAndViews(options.bridge)
  });

  register({
    name: 'read_workspace_files',
    description: 'Read SQL Service Designer YAML file summaries from the workspace.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        file: { type: 'string' },
        includeContent: { type: 'boolean' }
      },
      additionalProperties: false
    },
    confirmationRequired: false,
    handler: async (input) => readWorkspaceFiles(options.workspaceRoot, input)
  });

  register({
    name: 'read_database_folder',
    description: 'Read generated changelog files from the workspace Database folder.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    confirmationRequired: false,
    handler: async () => readDatabaseFolder(options.workspaceRoot)
  });

  register({
    name: 'build_assistant_context',
    description: 'Build SSD documentation-grounded context for the VS Code chat participant.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        sessionHistory: { type: 'array' }
      },
      additionalProperties: false
    },
    confirmationRequired: false,
    handler: async (input) => buildAssistantContext(options.workspaceRoot, input)
  });

  register({
    name: 'plan_api_from_sql_object',
    description: 'Create a read-only API generation plan for a table, view, or stored procedure. Does not write files.',
    inputSchema: {
      type: 'object',
      properties: {
        sqlObjectType: { type: 'string' },
        schema: { type: 'string' },
        name: { type: 'string' },
        apiName: { type: 'string' },
        route: { type: 'string' },
        method: { type: 'string' }
      },
      additionalProperties: false
    },
    confirmationRequired: false,
    handler: async (input) => planApiFromSqlObject(options.workspaceRoot, options.bridge, input)
  });

  register({
    name: 'create_api_from_sql_object',
    description: 'Generate SSD API YAML files for a table or view after confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        sqlObjectType: { type: 'string' },
        schema: { type: 'string' },
        name: { type: 'string' },
        apiName: { type: 'string' },
        route: { type: 'string' },
        method: { type: 'string' },
        confirmationId: { type: 'string' },
        confirmed: { type: 'boolean' }
      },
      additionalProperties: false
    },
    confirmationRequired: true,
    handler: async (input) => createApiFromSqlObject(options.workspaceRoot, options.bridge, input)
  });

  register({
    name: 'write_yaml_file',
    description: 'Write a single SSD YAML or test file after confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
        kind: { type: 'string' },
        confirmationId: { type: 'string' },
        confirmed: { type: 'boolean' }
      },
      additionalProperties: false
    },
    confirmationRequired: true,
    handler: async (input) => writeYamlFile(options.workspaceRoot, input)
  });

  return {
    getTool(name: string) {
      return tools.get(name);
    },
    listTools() {
      return [...tools.values()].map(({ handler, ...tool }) => tool);
    },
    async callTool(name: string, input: Record<string, unknown> = {}) {
      const tool = tools.get(name);
      if (!tool) throw new Error(`Tool is not registered: ${name}`);
      return tool.handler(input);
    }
  };
}
