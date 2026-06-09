import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectSkill } from '../src/agent/skillRouter.mts';
import { createBridgeClient } from '../src/ipc/bridgeClient.mts';
import { ToolErrors } from '../src/errors.mts';
import { readWorkspaceFiles } from '../src/tools/fileSystem.mts';
import { listStoredProcedures } from '../src/tools/introspection.mts';
import { createToolRegistry } from '../src/tools/registry.mts';
import { summarizeDatabaseFolder } from '../src/tools/changelog.mts';

const tests: { name: string; fn: () => Promise<void> | void }[] = [];
const test = (name: string, fn: () => Promise<void> | void) => tests.push({ name, fn });

test('skill router selects explore-database for read/explore messages', () => {
  assert.equal(selectSkill('show me stored procs'), 'explore-database');
  assert.equal(selectSkill('what tables exist'), 'explore-database');
});

test('skill router selects create-ssd-api for build messages', () => {
  assert.equal(selectSkill('create an API for Products'), 'create-ssd-api');
});

test('skill router defaults to explain-ssd', () => {
  assert.equal(selectSkill('how does a controller work'), 'explain-ssd');
});

test('bridge client returns BRIDGE_NOT_READY after readiness attempts fail', async () => {
  const bridge = createBridgeClient({
    attempts: 2,
    intervalMs: 0,
    sleep: async () => undefined,
    fetchImpl: async () => {
      throw new Error('offline');
    }
  });

  assert.deepEqual(await bridge.execute('mssql.getConnections'), ToolErrors.bridgeNotReady);
});

test('readWorkspaceFiles returns summaries by default', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-assistant-'));
  await fs.mkdir(path.join(root, 'api'), { recursive: true });
  await fs.writeFile(path.join(root, 'api', 'Products.mdl.yaml'), [
    'name: Products',
    'displayName: "Products"',
    'fields:',
    '  productId:',
    '    type: int',
    '  productName:',
    '    type: string'
  ].join('\n'));

  const result = await readWorkspaceFiles(root);
  assert.deepEqual(result.files, [{
    path: 'api/Products.mdl.yaml',
    kind: 'model',
    name: 'Products',
    displayName: 'Products',
    route: undefined,
    model: undefined,
    target: undefined,
    storedProcedure: undefined,
    fieldCount: 2,
    operationCount: 0
  }]);
});

test('listStoredProcedures returns NO_CONNECTION when bridge has no connections', async () => {
  const bridge = {
    async waitUntilReady() { return true; },
    async execute(command: string) {
      if (command === 'mssql.getConnections') return [];
      return [];
    }
  };

  assert.deepEqual(await listStoredProcedures(bridge), ToolErrors.noConnection);
});

test('summarizeDatabaseFolder lists stored procedures from changelog paths', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-database-'));
  const changesetDir = path.join(
    root,
    'Database',
    'SampleDB',
    'Structure',
    'Programmability',
    'Stored Procedures',
    'Changesets'
  );
  await fs.mkdir(changesetDir, { recursive: true });
  await fs.writeFile(path.join(changesetDir, 'usp_GetUsers.yaml'), 'databaseChangeLog: []');

  const result = await summarizeDatabaseFolder(root);
  assert.deepEqual(result.storedProcedures, ['usp_GetUsers']);
  assert.equal(result.changelogCount, 1);
});

test('Phase 1 registry exposes only read-only tools', () => {
  const bridge = {
    async waitUntilReady() { return true; },
    async execute() { return []; }
  };
  const registry = createToolRegistry({ workspaceRoot: process.cwd(), bridge });
  const names = registry.listTools().map((tool: any) => tool.name).sort();

  assert.deepEqual(names, [
    'build_assistant_context',
    'list_stored_procedures',
    'list_tables_and_views',
    'read_database_folder',
    'read_workspace_files'
  ]);
  assert.equal(registry.getTool('write_yaml_file'), undefined);
  assert.equal(registry.getTool('run_ssd_command'), undefined);
  assert.equal(registry.getTool('git_stage_and_commit'), undefined);
});

test('build_assistant_context grounds answers in SSD docs', async () => {
  const bridge = {
    async waitUntilReady() { return true; },
    async execute() { return []; }
  };
  const registry = createToolRegistry({ workspaceRoot: process.cwd(), bridge });
  const result = await registry.callTool('build_assistant_context', {
    prompt: 'explain command files',
    sessionHistory: []
  }) as { skill: string; systemPrompt: string };

  assert.equal(result.skill, 'explain-ssd');
  assert.match(result.systemPrompt, /SQL SERVICE DESIGNER DOCUMENTATION/);
  assert.match(result.systemPrompt, /DATABASE FOLDER SUMMARY/);
  assert.match(result.systemPrompt, /\.cmd\.yaml/);
  assert.match(result.systemPrompt, /stored procedure/i);
});

let failures = 0;
for (const { name, fn } of tests) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`not ok - ${name}`);
    console.error(error);
  }
}

if (failures > 0) process.exitCode = 1;
else console.log(`\n${tests.length} tests passed.`);
