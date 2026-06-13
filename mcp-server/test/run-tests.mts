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
    { name: 'UserId', type: 'int', isPrimaryKey: true },
    { name: 'UserName', type: 'nvarchar', maxLength: 100, checkConstraint: "[UserName] LIKE '%@%.%'" },
    { name: 'Age', type: 'int', checkConstraint: '[Age]>=(0) AND [Age]<=(150)' },
    { name: 'TotalOrderAmount', type: 'decimal', precision: 10, scale: 2 }
  ], 'view', 'vw_ActiveUsersWithOrders');

  assert.match(model, /displayName: ""/);
  assert.match(model, /description: ""/);
  assert.match(model, /dbSource:/);
  assert.match(model, /type: view/);
  assert.match(model, /name: vw_ActiveUsersWithOrders/);
  assert.match(model, /UserId:\n    type: int\n    description: ""\n    dbName: UserId\n    isKey: true/);
  assert.match(model, /UserName:/);
  assert.match(model, /dbName: UserName/);
  assert.match(model, /maxLength: 100/);
  assert.doesNotMatch(model, /LIKE/);
  assert.match(model, /Age:\n    type: int[\s\S]*validation:\n      minValue: 0\n      maxValue: 150/);
  assert.match(model, /TotalOrderAmount:/);
  assert.match(model, /precision: 10/);
  assert.match(model, /scale: 2/);
  assert.equal(renderQueryYaml('GetActiveUsersWithOrders', 'vw_ActiveUsersWithOrders', './UserModel.mdl.yaml'), [
    'displayName: ""',
    'description: ""',
    'target: vw_ActiveUsersWithOrders',
    'model: ./UserModel.mdl.yaml'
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
  assert.deepEqual(result.questions, []);
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.ssdType]), [
    ['userId', 'int'],
    ['username', 'string'],
    ['isActive', 'bool']
  ]);
  assert.match(result.plan.filesToCreate[0].preview, /displayName: ""/);
  assert.match(result.plan.filesToCreate[0].preview, /dbSource:/);
  assert.match(result.plan.filesToCreate[0].preview, /type: view/);
  assert.match(result.plan.filesToCreate[0].preview, /maxLength: 100/);
});

test('planApiFromSqlObject creates a read-only table API plan with type mappings', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-api-plan-table-'));
  const bridge = fakeBridge({
    tableRows: [
      {
        schema_name: 'dbo',
        table_name: 'Users',
        type_desc: 'USER_TABLE',
        column_name: 'Id',
        column_type: 'int',
        max_length: 4,
        precision: 10,
        scale: 0,
        is_nullable: false,
        is_primary_key: true
      },
      {
        schema_name: 'dbo',
        table_name: 'Users',
        type_desc: 'USER_TABLE',
        column_name: 'Name',
        column_type: 'nvarchar',
        max_length: 100,
        precision: 0,
        scale: 0,
        is_nullable: false
      },
      {
        schema_name: 'dbo',
        table_name: 'Users',
        type_desc: 'USER_TABLE',
        column_name: 'Email',
        column_type: 'nvarchar',
        max_length: 100,
        precision: 0,
        scale: 0,
        is_nullable: false
      }
    ]
  });

  const result = await planApiFromSqlObject(root, bridge, {
    sqlObjectType: 'table',
    schema: 'dbo',
    name: 'Users',
    route: '/api/users'
  }) as any;

  assert.equal(result.plan.apiName, 'Users');
  assert.equal(result.plan.route, '/api/users');
  assert.equal(result.plan.method, 'GET');
  assert.deepEqual(result.questions, []);
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.ssdType]), [
    ['Id', 'int'],
    ['Name', 'string'],
    ['Email', 'string']
  ]);
  assert.match(result.plan.filesToCreate[0].preview, /type: table/);
  assert.match(result.plan.filesToCreate[0].preview, /name: Users/);
  assert.match(result.plan.filesToCreate[0].preview, /Id:\n    type: int/);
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
  assert.match(result.plan.filesToCreate.find((file: any) => file.type === 'query').preview, /model: .*ActiveUsersWithOrders\.mdl\.yaml/);
  assert.match(result.plan.filesToCreate.find((file: any) => file.type === 'controller').preview, /name: ActiveUsersWithOrdersController/);
  assert.match(result.plan.filesToCreate.find((file: any) => file.type === 'controller').preview, /type: web/);
  assert.match(result.warnings.join('\n'), /inferred from the SQL Service Designer changelog YAML files|workspace YAML definition/);
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.sqlType, entry.ssdType]), [
    ['UserId', 'int', 'int'],
    ['UserName', 'nvarchar(100)', 'string'],
    ['Email', 'nvarchar(100)', 'string'],
    ['Age', 'int', 'int'],
    ['Salary', 'decimal(10,2)', 'decimal'],
    ['DepartmentName', 'nvarchar(100)', 'string'],
    ['TotalOrders', 'int', 'int'],
    ['TotalOrderAmount', 'decimal(38,2)', 'decimal'],   // SUM Rule 7: decimal(38,2)
    ['HireDate', 'datetime', 'DateTime'],
    ['CreatedDate', 'datetime', 'DateTime']
  ]);
  assert.match(result.plan.filesToCreate[0].preview, /UserName:/);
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
  assert.deepEqual(result.questions, []);
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.sqlType, entry.ssdType]), [
    ['UserId', 'int', 'int'],
    ['UserName', 'nvarchar(100)', 'string'],
    ['Email', 'nvarchar(100)', 'string'],
    ['Age', 'int', 'int'],
    ['Salary', 'decimal(10,2)', 'decimal'],
    ['DepartmentName', 'nvarchar(100)', 'string'],
    ['TotalOrders', 'int', 'int'],
    ['TotalOrderAmount', 'decimal(38,2)', 'decimal'],   // SUM Rule 7: decimal(38,2)
    ['HireDate', 'datetime', 'DateTime'],
    ['CreatedDate', 'datetime', 'DateTime']
  ]);
});

test('planApiFromSqlObject finds nested Database folders inside a workspace sample', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-nested-db-'));
  const databaseRoot = path.join(root, 'MixedVerbsCRUD', 'Database', 'SampleDB');
  const tableDir = path.join(databaseRoot, 'Structure', 'Tables');
  const viewDir = path.join(databaseRoot, 'Structure', 'Views', 'Create');
  await fs.mkdir(tableDir, { recursive: true });
  await fs.mkdir(viewDir, { recursive: true });

  await fs.writeFile(path.join(tableDir, 'Users.yaml'), [
    'databaseChangeLog:',
    '- changeSet:',
    '    id: users-table',
    '    author: test',
    '    changes:',
    '    - createTable:',
    '        tableName: Users',
    '        schemaName: dbo',
    '        columns:',
    '        - column:',
    '            name: Id',
    '            type: int',
    '            constraints:',
    '              primaryKey: true',
    '              nullable: false',
    '        - column:',
    '            name: Name',
    '            type: nvarchar(100)',
    '            constraints:',
    '              nullable: false'
  ].join('\n'));

  await fs.writeFile(path.join(viewDir, 'vw_NestedUsers.yaml'), [
    'databaseChangeLog:',
    '- changeSet:',
    '    id: nested-users-view',
    '    author: test',
    '    changes:',
    '    - createView:',
    '        schemaName: dbo',
    '        selectQuery: "SELECT u.Id AS UserId, u.Name AS UserName FROM Users u"',
    '        viewName: vw_NestedUsers'
  ].join('\n'));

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
    name: 'vw_NestedUsers'
  }) as any;

  assert.equal(result.plan.source, 'workspace');
  assert.equal(result.plan.route, '/api/nested-users');
  assert.deepEqual(result.questions, []);
  assert.deepEqual(result.typeMapping.map((entry: any) => [entry.sqlField, entry.sqlType, entry.ssdType]), [
    ['UserId', 'int', 'int'],
    ['UserName', 'string', 'string']
  ]);
  assert.match(result.plan.filesToCreate[0].preview, /displayName: ""/);
  assert.equal(result.plan.steps[0], 'Matched workspace definition for dbo.vw_NestedUsers.');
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
    ['AverageSalary', 'decimal(38,6)', 'decimal'],   // AVG Rule 7: decimal(38,6)
    ['MaxSalary', 'decimal(10,2)', 'decimal'],        // MAX inherits source column
    ['MinSalary', 'decimal(10,2)', 'decimal']         // MIN inherits source column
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

test('createApiFromSqlObject previews and writes view API files with confirmation', async () => {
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
        is_nullable: false,
        is_primary_key: true
      }
    ]
  });
  const registry = createToolRegistry({ workspaceRoot: root, bridge });

  const preview = await registry.callTool('create_api_from_sql_object', {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_ActiveUsers'
  }) as any;

  assert.equal(preview.preview, true);
  assert.match(preview.message, /Preview ready/i);
  assert.equal(preview.files.length, 4);

  const written = await registry.callTool('create_api_from_sql_object', {
    sqlObjectType: 'view',
    schema: 'dbo',
    name: 'vw_ActiveUsers',
    confirmed: true,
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
  const modelContent = await fs.readFile(path.join(root, 'MixedVerbsCRUD', 'models', 'ActiveUsers.mdl.yaml'), 'utf8');
  const controllerContent = await fs.readFile(path.join(root, 'MixedVerbsCRUD', 'controller', 'ActiveUsersController.ctl.yaml'), 'utf8');
  assert.match(modelContent, /displayName: ""/);
  assert.match(modelContent, /dbSource:/);
  assert.match(modelContent, /userId:\n    type: int\n    description: ""\n    dbName: userId\n    isKey: true/);
  assert.match(controllerContent, /type: web/);
});

test('createApiFromSqlObject previews and writes table API files with confirmation', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wms-api-write-table-'));
  const bridge = fakeBridge({
    tableRows: [
      {
        schema_name: 'dbo',
        table_name: 'Users',
        type_desc: 'USER_TABLE',
        column_name: 'Id',
        column_type: 'int',
        max_length: 4,
        precision: 10,
        scale: 0,
        is_nullable: false,
        is_primary_key: true
      },
      {
        schema_name: 'dbo',
        table_name: 'Users',
        type_desc: 'USER_TABLE',
        column_name: 'Name',
        column_type: 'nvarchar',
        max_length: 100,
        precision: 0,
        scale: 0,
        is_nullable: false
      }
    ]
  });
  const registry = createToolRegistry({ workspaceRoot: root, bridge });

  const preview = await registry.callTool('create_api_from_sql_object', {
    sqlObjectType: 'table',
    schema: 'dbo',
    name: 'Users'
  }) as any;

  assert.equal(preview.preview, true);
  assert.match(preview.message, /Preview ready/i);
  assert.equal(preview.files.length, 4);

  const written = await registry.callTool('create_api_from_sql_object', {
    sqlObjectType: 'table',
    schema: 'dbo',
    name: 'Users',
    confirmed: true,
  }) as any;

  assert.equal(written.ok, true);
  assert.deepEqual(written.writtenFiles.sort(), [
    path.join('MixedVerbsCRUD', 'controller', 'UsersController.ctl.yaml').replaceAll(path.sep, '/'),
    path.join('MixedVerbsCRUD', 'models', 'Users.mdl.yaml').replaceAll(path.sep, '/'),
    path.join('MixedVerbsCRUD', 'query', 'GetUsers.qry.yaml').replaceAll(path.sep, '/'),
    path.join('MixedVerbsCRUD', 'tests', 'GetUsers.http').replaceAll(path.sep, '/')
  ].sort());
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'models', 'Users.mdl.yaml')));
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'query', 'GetUsers.qry.yaml')));
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'controller', 'UsersController.ctl.yaml')));
  assert.ok(await fs.stat(path.join(root, 'MixedVerbsCRUD', 'tests', 'GetUsers.http')));
  const modelContent = await fs.readFile(path.join(root, 'MixedVerbsCRUD', 'models', 'Users.mdl.yaml'), 'utf8');
  const controllerContent = await fs.readFile(path.join(root, 'MixedVerbsCRUD', 'controller', 'UsersController.ctl.yaml'), 'utf8');
  assert.match(modelContent, /type: table/);
  assert.match(modelContent, /name: Users/);
  assert.match(controllerContent, /type: web/);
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
