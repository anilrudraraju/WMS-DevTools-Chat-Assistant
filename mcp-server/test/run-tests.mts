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
import { mapSqlTypeToSsd, planApiFromSqlObject } from '../src/tools/apiPlanner.mts';
import { renderModelYaml, renderQueryYaml } from '../src/templates/apiTemplates.mts';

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

test('bridge client returns BRIDGE_TIMEOUT when a request stalls', async () => {
  let callCount = 0;
  const bridge = createBridgeClient({
    attempts: 1,
    intervalMs: 0,
    requestTimeoutMs: 5,
    sleep: async () => undefined,
    fetchImpl: async () => {
      callCount += 1;
      if (callCount === 1) return { ok: true } as Response;
      return new Promise(() => undefined);
    }
  });

  assert.deepEqual(await bridge.execute('mssql.getConnections'), ToolErrors.bridgeTimeout);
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

test('registry exposes Phase 2B generator tools and keeps SSD command/Git tools out', () => {
  const bridge = {
    async waitUntilReady() { return true; },
    async execute() { return []; }
  };
  const registry = createToolRegistry({ workspaceRoot: process.cwd(), bridge });
  const names = registry.listTools().map((tool: any) => tool.name).sort();

  assert.deepEqual(names, [
    'build_assistant_context',
    'create_api_from_sql_object',
    'list_stored_procedures',
    'list_tables_and_views',
    'plan_api_from_sql_object',
    'read_database_folder',
    'read_workspace_files',
    'write_yaml_file'
  ]);
  assert.equal(registry.getTool('run_ssd_command'), undefined);
  assert.equal(registry.getTool('git_stage_and_commit'), undefined);
});

test('mapSqlTypeToSsd maps common SQL Server types to SSD types', () => {
  assert.deepEqual(mapSqlTypeToSsd({ name: 'isActive', type: 'bit' }), { type: 'bool' });
  assert.deepEqual(mapSqlTypeToSsd({ name: 'createdAt', type: 'datetime2' }), { type: 'DateTime' });
  assert.deepEqual(mapSqlTypeToSsd({ name: 'username', type: 'nvarchar', maxLength: 100 }), {
    type: 'string',
    validation: { maxLength: 100 }
  });
  assert.deepEqual(mapSqlTypeToSsd({ name: 'amount', type: 'decimal', precision: 10, scale: 2 }), {
    type: 'decimal',
    validation: { precision: 10, scale: 2 }
  });
});

test('API templates render reusable SSD YAML previews', () => {
  const model = renderModelYaml('ActiveUsersWithOrders', [
    { name: 'UserName', type: 'nvarchar', maxLength: 100 },
    { name: 'TotalOrderAmount', type: 'decimal', precision: 10, scale: 2 }
  ]);

  assert.match(model, /name: ActiveUsersWithOrders/);
  assert.match(model, /userName:/);
  assert.match(model, /maxLength: 100/);
  assert.match(model, /totalOrderAmount:/);
  assert.match(model, /precision: 10/);
  assert.equal(renderQueryYaml('GetActiveUsersWithOrders', 'vw_ActiveUsersWithOrders', 'ActiveUsersWithOrders'), [
    'name: GetActiveUsersWithOrders',
    'displayName: "Get Active Users With Orders"',
    'target: vw_ActiveUsersWithOrders',
    'model: ActiveUsersWithOrders'
  ].join('\n'));
});

test('planApiFromSqlObject creates a read-only view API plan with type mappings', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-api-plan-'));
  const bridge = fakeBridge({
    tableRows: [
      {
        schema_name: 'dbo',
        table_name: 'vw_ActiveUsers',
        type_desc: 'VIEW',
        column_name: 'userId',
        column_type: 'int',
        max_length: 4,
        precision: 10,
        scale: 0,
        is_nullable: false
      },
      {
        schema_name: 'dbo',
        table_name: 'vw_ActiveUsers',
        type_desc: 'VIEW',
        column_name: 'username',
        column_type: 'nvarchar',
        max_length: 200,
        precision: 0,
        scale: 0,
        is_nullable: false
      },
      {
        schema_name: 'dbo',
        table_name: 'vw_ActiveUsers',
        type_desc: 'VIEW',
        column_name: 'isActive',
        column_type: 'bit',
        max_length: 1,
        precision: 1,
        scale: 0,
        is_nullable: false
      }
    ]
  });

  const result = await planApiFromSqlObject(root, bridge, {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_ActiveUsers',
    route: '/api/users'
  }) as any;

  assert.equal(result.plan.apiName, 'ActiveUsers');
  assert.equal(result.plan.route, '/api/users');
  assert.equal(result.plan.method, 'GET');
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.ssdType]), [
    ['userId', 'int'],
    ['username', 'string'],
    ['isActive', 'bool']
  ]);
  assert.match(result.plan.filesToCreate[0].preview, /type: string/);
  assert.match(result.plan.filesToCreate[0].preview, /maxLength: 100/);
});

test('planApiFromSqlObject falls back to Database YAML when live DB is unavailable', async () => {
  const root = path.resolve(process.cwd(), '..');
  const bridge = {
    async waitUntilReady() { return true; },
    async execute(command: string) {
      if (command === 'mssql.getConnections') return [];
      return [];
    }
  };

  const result = await planApiFromSqlObject(root, bridge, {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_ActiveUsersWithOrders'
  }) as any;

  assert.equal(result.plan.apiName, 'ActiveUsersWithOrders');
  assert.equal(result.plan.method, 'GET');
  assert.equal(result.plan.filesToCreate.find((file: any) => file.type === 'model').path, 'MixedVerbsCRUD/models/ActiveUsersWithOrders.mdl.yaml');
  assert.equal(result.plan.filesToCreate.find((file: any) => file.type === 'query').path, 'MixedVerbsCRUD/query/GetActiveUsersWithOrders.qry.yaml');
  assert.equal(result.plan.filesToCreate.find((file: any) => file.type === 'controller').path, 'MixedVerbsCRUD/controller/ActiveUsersWithOrdersController.ctl.yaml');
  assert.match(result.plan.filesToCreate.find((file: any) => file.type === 'query').preview, /model: ActiveUsersWithOrders/);
  assert.match(result.plan.filesToCreate.find((file: any) => file.type === 'controller').preview, /name: ActiveUsersWithOrdersController/);
  assert.match(result.warnings.join('\n'), /inferred from the SQL Service Designer changelog YAML files|workspace YAML definition/);
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.sqlType, entry.ssdType]), [
    ['UserId', 'int', 'int'],
    ['UserName', 'nvarchar(100)', 'string'],
    ['Email', 'nvarchar(100)', 'string'],
    ['Age', 'int', 'int'],
    ['Salary', 'decimal(10,2)', 'decimal'],
    ['DepartmentName', 'nvarchar(100)', 'string'],
    ['TotalOrders', 'int', 'int'],
    ['TotalOrderAmount', 'decimal(10,2)', 'decimal'],
    ['HireDate', 'datetime', 'DateTime'],
    ['CreatedDate', 'datetime', 'DateTime']
  ]);
  assert.match(result.plan.filesToCreate[0].preview, /userName:/);
  assert.match(result.plan.filesToCreate[0].preview, /maxLength: 100/);
});

test('planApiFromSqlObject prefers workspace YAML for exact view mapping', async () => {
  const root = path.resolve(process.cwd(), '..');
  const bridge = {
    async waitUntilReady() { return true; },
    async execute() {
      throw new Error('bridge should not be called when workspace YAML exists');
    }
  };

  const result = await planApiFromSqlObject(root, bridge, {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_ActiveUsersWithOrders'
  }) as any;

  assert.equal(result.plan.source, 'workspace');
  assert.equal(result.plan.steps[0], 'Matched workspace definition for dbo.vw_ActiveUsersWithOrders.');
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.sqlType, entry.ssdType]), [
    ['UserId', 'int', 'int'],
    ['UserName', 'nvarchar(100)', 'string'],
    ['Email', 'nvarchar(100)', 'string'],
    ['Age', 'int', 'int'],
    ['Salary', 'decimal(10,2)', 'decimal'],
    ['DepartmentName', 'nvarchar(100)', 'string'],
    ['TotalOrders', 'int', 'int'],
    ['TotalOrderAmount', 'decimal(10,2)', 'decimal'],
    ['HireDate', 'datetime', 'DateTime'],
    ['CreatedDate', 'datetime', 'DateTime']
  ]);
});

test('planApiFromSqlObject maps aggregate salary columns as decimal', async () => {
  const root = path.resolve(process.cwd(), '..');
  const bridge = {
    async waitUntilReady() { return true; },
    async execute(command: string) {
      if (command === 'mssql.getConnections') return [];
      return [];
    }
  };

  const result = await planApiFromSqlObject(root, bridge, {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_UserDepartmentSummary'
  }) as any;

  assert.deepEqual(result.typeMapping.filter((entry: any) => ['AverageSalary', 'MaxSalary', 'MinSalary'].includes(entry.sqlField)).map((entry: any) => [entry.sqlField, entry.sqlType, entry.ssdType]), [
    ['AverageSalary', 'decimal(10,2)', 'decimal'],
    ['MaxSalary', 'decimal(10,2)', 'decimal'],
    ['MinSalary', 'decimal(10,2)', 'decimal']
  ]);
});

test('planApiFromSqlObject warns for mutating stored procedures', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-proc-plan-'));
  const bridge = fakeBridge({
    procedureRows: [
      {
        schema_name: 'dbo',
        name: 'usp_DeleteUser',
        param_name: '@userId',
        param_type: 'int',
        max_length: 4,
        precision: 10,
        scale: 0,
        is_output: false
      }
    ]
  });

  const result = await planApiFromSqlObject(root, bridge, {
    sqlObjectType: 'storedProcedure',
    schema: 'dbo',
    name: 'usp_DeleteUser'
  }) as any;

  assert.equal(result.plan.method, 'POST');
  assert.match(result.warnings[0], /write operation/i);
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlParam, entry.source, entry.ssdType]), [
    ['@userId', 'body', 'int']
  ]);
});

test('planApiFromSqlObject falls back to workspace stored procedure SQL when the database is unavailable', async () => {
  const root = path.resolve(process.cwd(), '..');
  const bridge = {
    async waitUntilReady() { return true; },
    async execute(command: string) {
      if (command === 'mssql.getConnections') return [];
      return [];
    }
  };

  const result = await planApiFromSqlObject(root, bridge, {
    sqlObjectType: 'storedProcedure',
    schema: 'dbo',
    name: 'usp_GetUserWithOutputParams'
  }) as any;

  assert.equal(result.plan.source, 'workspace');
  assert.match(result.plan.steps[0], /workspace/i);
  assert.ok(result.typeMapping.some((entry: any) => entry.direction === 'output'));
  assert.match(result.warnings.join(' '), /workspace SQL definition/i);
});

test('createApiFromSqlObject stages and writes table API files with confirmation', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-api-write-'));
  const bridge = fakeBridge({
    tableRows: [
      {
        schema_name: 'dbo',
        table_name: 'vw_ActiveUsers',
        type_desc: 'VIEW',
        column_name: 'userId',
        column_type: 'int',
        max_length: 4,
        precision: 10,
        scale: 0,
        is_nullable: false
      }
    ]
  });
  const registry = createToolRegistry({ workspaceRoot: root, bridge });

  const preview = await registry.callTool('create_api_from_sql_object', {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_ActiveUsers'
  }) as any;

  assert.equal(preview.confirmationRequired, true);
  assert.ok(typeof preview.confirmationId === 'string');
  assert.match(preview.message, /Preview ready/i);
  assert.equal(preview.files.length, 4);

  const written = await registry.callTool('create_api_from_sql_object', {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_ActiveUsers',
    confirmed: true,
    confirmationId: preview.confirmationId
  }) as any;

  assert.equal(written.ok, true);
  assert.deepEqual(written.writtenFiles.sort(), [
    path.join('MixedVerbsCRUD', 'controller', 'ActiveUsersController.ctl.yaml').replaceAll(path.sep, '/'),
    path.join('MixedVerbsCRUD', 'models', 'ActiveUsers.mdl.yaml').replaceAll(path.sep, '/'),
    path.join('MixedVerbsCRUD', 'query', 'GetActiveUsers.qry.yaml').replaceAll(path.sep, '/'),
    path.join('MixedVerbsCRUD', 'tests', 'GetActiveUsers.http').replaceAll(path.sep, '/')
  ].sort());
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'models', 'ActiveUsers.mdl.yaml')));
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'query', 'GetActiveUsers.qry.yaml')));
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'controller', 'ActiveUsersController.ctl.yaml')));
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'tests', 'GetActiveUsers.http')));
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

function fakeBridge({ tableRows = [], procedureRows = [] }: {
  tableRows?: Record<string, unknown>[];
  procedureRows?: Record<string, unknown>[];
}) {
  return {
    async waitUntilReady() { return true; },
    async execute(command: string, args?: unknown[]) {
      if (command === 'mssql.getConnections') return [{ id: 'test' }];
      if (command === 'mssql.runQuery') {
        const sql = String((args ?? [])[0] ?? '');
        if (sql.includes('sys.procedures')) return procedureRows;
        if (sql.includes('sys.objects')) return tableRows;
      }
      return [];
    }
  };
}
