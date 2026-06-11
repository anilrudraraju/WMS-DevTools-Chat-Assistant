import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BridgeClient } from '../ipc/bridgeClient.mts';
import { isToolError } from '../errors.mts';
import { readWorkspaceFiles } from './fileSystem.mts';
import { listStoredProcedures, listTablesAndViews } from './introspection.mts';

type SqlObjectType = 'table' | 'view' | 'storedProcedure';

interface PlanInput {
  sqlObjectType?: string;
  schema?: string;
  name?: string;
  apiName?: string;
  route?: string;
  method?: string;
}

interface ColumnLike {
  name: string;
  type: string;
  maxLength?: number | 'max';
  precision?: number;
  scale?: number;
  nullable?: boolean;
  direction?: string;
}

interface SqlObjectLike {
  schema: string;
  name: string;
  type: 'table' | 'view';
  columns: ColumnLike[];
  source?: 'database' | 'workspace';
  fallbackWarnings?: string[];
}

interface WorkspaceSummary {
  files?: Array<{
    path: string;
    kind?: string;
    name?: string;
    route?: string;
    model?: string;
    target?: string;
    storedProcedure?: string;
  }>;
}

const MUTATING_PROC_KEYWORDS = [
  'create',
  'update',
  'delete',
  'insert',
  'upsert',
  'merge',
  'archive',
  'remove',
  'bulk'
];

export async function planApiFromSqlObject(
  workspaceRoot: string,
  bridge: BridgeClient,
  input: PlanInput
) {
  const sqlObjectType = normalizeSqlObjectType(input.sqlObjectType);
  const name = requiredString(input.name, 'name');
  const schema = input.schema || 'dbo';
  const workspace = await readWorkspaceFiles(workspaceRoot) as WorkspaceSummary;

  if (sqlObjectType === 'storedProcedure') {
    const procedures = await listStoredProcedures(bridge);
    if (isToolError(procedures)) return procedures;
    const procedure = findProcedure(procedures, schema, name);
    if (!procedure) {
      return {
        plan: null,
        typeMapping: [],
        questions: [],
        warnings: [`Stored procedure ${schema}.${name} was not found in the active database connection.`]
      };
    }
    return buildStoredProcedurePlan(procedure, workspace, input);
  }

  const objects = await listTablesAndViews(bridge);
  if (isToolError(objects)) {
    const fallback = await readSqlObjectFromWorkspace(workspaceRoot, sqlObjectType, schema, name);
    if (fallback) return buildTableOrViewPlan(fallback, workspace, input);
    return objects;
  }
  const sqlObject = findTableOrView(objects, sqlObjectType, schema, name);
  if (!sqlObject) {
    const fallback = await readSqlObjectFromWorkspace(workspaceRoot, sqlObjectType, schema, name);
    if (fallback) return buildTableOrViewPlan(fallback, workspace, input);
    return {
      plan: null,
      typeMapping: [],
      questions: [],
      warnings: [`${capitalize(sqlObjectType)} ${schema}.${name} was not found in the active database connection.`]
    };
  }
  return buildTableOrViewPlan(sqlObject, workspace, input);
}

export function mapSqlTypeToSsd(column: ColumnLike) {
  const sqlType = column.type.toLowerCase();
  if (sqlType === 'bigint') return { type: 'long' };
  if (sqlType === 'smallint') return { type: 'short' };
  if (sqlType === 'tinyint') return { type: 'byte' };
  if (sqlType === 'bit') return { type: 'bool' };
  if (sqlType === 'float') return { type: 'double' };
  if (sqlType === 'real') return { type: 'float' };
  if (['datetime', 'datetime2', 'date', 'smalldatetime'].includes(sqlType)) return { type: 'DateTime' };
  if (sqlType === 'uniqueidentifier') return { type: 'Guid' };
  if (['decimal', 'numeric'].includes(sqlType)) {
    return {
      type: 'decimal',
      validation: {
        precision: column.precision || undefined,
        scale: column.scale ?? undefined
      }
    };
  }
  if (['money', 'smallmoney'].includes(sqlType)) {
    return { type: 'decimal', validation: { precision: 19, scale: 4 } };
  }
  if (['nvarchar', 'varchar', 'char', 'nchar'].includes(sqlType)) {
    return {
      type: 'string',
      validation: typeof column.maxLength === 'number' ? { maxLength: column.maxLength } : undefined
    };
  }
  if (['int', 'string'].includes(sqlType)) return { type: sqlType };
  return { type: 'string' };
}

function buildTableOrViewPlan(sqlObject: SqlObjectLike, workspace: WorkspaceSummary, input: PlanInput) {
  const apiName = toPascalCase(input.apiName || stripKnownPrefix(sqlObject.name));
  const modelName = singularize(apiName);
  const queryName = apiName.startsWith('Get') ? apiName : `Get${apiName}`;
  const controllerName = `${modelName}Controller`;
  const route = normalizeRoute(input.route || toKebabCase(apiName));
  const method = (input.method || 'GET').toUpperCase();
  const columns = Array.isArray(sqlObject.columns) ? sqlObject.columns as ColumnLike[] : [];
  const modelExists = hasWorkspaceFile(workspace, 'model', modelName);
  const controller = findController(workspace, route, controllerName);
  const typeMapping = columns.map((column) => ({
    sqlField: column.name,
    sqlType: describeSqlType(column),
    ssdType: mapSqlTypeToSsd(column).type,
    validation: mapSqlTypeToSsd(column).validation
  }));

  const filesToCreate = [];
  if (!modelExists) {
    filesToCreate.push({
      type: 'model',
      path: `MixedVerbsCRUD/models/${modelName}.mdl.yaml`,
      preview: renderModelYaml(modelName, columns)
    });
  }
  filesToCreate.push({
    type: 'query',
    path: `MixedVerbsCRUD/query/${queryName}.qry.yaml`,
    preview: renderQueryYaml(queryName, sqlObject.name, modelName)
  });
  filesToCreate.push({
    type: 'httpTest',
    path: `MixedVerbsCRUD/tests/${queryName}.http`,
    preview: renderHttpTest(queryName, route, method)
  });

  const filesToUpdate = [];
  if (controller) {
    filesToUpdate.push({
      type: 'controller',
      path: controller.path,
      change: `Add operation ${queryName} to existing controller ${controller.name}.`
    });
  } else {
    filesToCreate.push({
      type: 'controller',
      path: `MixedVerbsCRUD/controller/${controllerName}.ctl.yaml`,
      preview: renderControllerYaml(controllerName, modelName, route, [queryName])
    });
  }

  return {
    plan: {
      apiName,
      route: `/api/${route}`,
      method,
      sqlObject: `${sqlObject.schema ?? 'dbo'}.${sqlObject.name}`,
      filesToCreate,
      filesToUpdate
    },
    typeMapping,
    questions: input.route ? [] : [`I suggested /api/${route}. Confirm this route before file generation.`],
    warnings: [
      ...(sqlObject.fallbackWarnings ?? []),
      ...(method !== 'GET' ? ['Tables and views should use GET query endpoints in Phase 2B.'] : [])
    ]
  };
}

async function readSqlObjectFromWorkspace(
  workspaceRoot: string,
  sqlObjectType: 'table' | 'view',
  schema: string,
  name: string
): Promise<SqlObjectLike | undefined> {
  const databaseRoot = path.join(workspaceRoot, 'Database');
  const tables = await readTablesFromWorkspace(databaseRoot);
  if (sqlObjectType === 'table') {
    const table = tables.find((candidate) => same(candidate.name, name) && same(candidate.schema, schema));
    return table
      ? {
          ...table,
          source: 'workspace',
          fallbackWarnings: ['Live DB introspection is unavailable, so this plan was inferred from SQL Service Designer table YAML files.']
        }
      : undefined;
  }

  const view = await readViewFromWorkspace(databaseRoot, schema, name, tables);
  return view
    ? {
        ...view,
        source: 'workspace',
        fallbackWarnings: [
          'Live DB introspection is unavailable, so this plan was inferred from SQL Service Designer changelog YAML files.',
          'View nullable behavior and derived aggregate result shapes should be validated against the live database before writing files.'
        ]
      }
    : undefined;
}

async function readTablesFromWorkspace(databaseRoot: string): Promise<SqlObjectLike[]> {
  const tableFiles = await findFiles(databaseRoot, (filePath) =>
    filePath.replaceAll(path.sep, '/').includes('/Structure/Tables/')
    && filePath.endsWith('.yaml')
    && !filePath.replaceAll(path.sep, '/').includes('/Changesets/')
  );
  const tables = [];
  for (const filePath of tableFiles) {
    const content = await fs.readFile(filePath, 'utf8');
    const table = parseCreateTableYaml(content);
    if (table) tables.push(table);
  }
  return tables;
}

async function readViewFromWorkspace(
  databaseRoot: string,
  schema: string,
  name: string,
  tables: SqlObjectLike[]
): Promise<SqlObjectLike | undefined> {
  const viewFiles = await findFiles(databaseRoot, (filePath) =>
    filePath.replaceAll(path.sep, '/').includes('/Structure/Views/')
    && filePath.endsWith('.yaml')
    && !filePath.replaceAll(path.sep, '/').includes('/Changesets/')
  );
  for (const filePath of viewFiles) {
    const content = await fs.readFile(filePath, 'utf8');
    const viewName = matchScalar(content, /^\s*viewName:\s*(.+)$/m);
    const schemaName = matchScalar(content, /^\s*schemaName:\s*(.+)$/m) ?? 'dbo';
    if (!viewName || !same(viewName, name) || !same(schemaName, schema)) continue;
    const selectQuery = parseSelectQuery(content);
    if (!selectQuery) continue;
    return {
      schema: schemaName,
      name: viewName,
      type: 'view',
      columns: inferViewColumns(selectQuery, tables)
    };
  }
  return undefined;
}

function parseCreateTableYaml(content: string): SqlObjectLike | undefined {
  const tableName = matchScalar(content, /^\s*tableName:\s*(.+)$/m);
  const schemaName = matchScalar(content, /^\s*schemaName:\s*(.+)$/m) ?? 'dbo';
  if (!tableName) return undefined;

  const columns = [];
  const columnPattern = /^\s*-\s*column:\s*\r?\n([\s\S]*?)(?=^\s*-\s*column:\s*$|^\s*schemaName:\s*|^\s*tableName:\s*|^- changeSet:|\z)/gm;
  for (const match of content.matchAll(columnPattern)) {
    const block = match[1];
    const columnName = matchScalar(block, /^\s*name:\s*(.+)$/m);
    const columnType = matchScalar(block, /^\s*type:\s*(.+)$/m);
    if (!columnName || !columnType) continue;
    columns.push({
      name: columnName,
      ...parseSqlType(columnType),
      nullable: !/^\s*nullable:\s*false\s*$/m.test(block)
    });
  }

  return { schema: schemaName, name: tableName, type: 'table', columns };
}

function parseSelectQuery(content: string): string | undefined {
  const match = content.match(/^\s*selectQuery:\s*"([\s\S]*?)"\s*\r?\n\s*viewName:/m);
  if (!match) return undefined;
  return match[1]
    .replace(/\\\r?\n\s*/g, '')
    .replace(/\\\s+/g, ' ')
    .replace(/\\n/g, '\n')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function inferViewColumns(selectQuery: string, tables: SqlObjectLike[]): ColumnLike[] {
  const aliasToTable = new Map<string, SqlObjectLike>();
  const relationPattern = /\b(?:FROM|JOIN)\s+([A-Za-z0-9_.[\]]+)\s+([A-Za-z0-9_]+)/gi;
  for (const match of selectQuery.matchAll(relationPattern)) {
    const tableName = match[1].replace(/[\[\]]/g, '').split('.').pop() ?? match[1];
    const alias = match[2];
    const table = tables.find((candidate) => same(candidate.name, tableName));
    if (table) aliasToTable.set(alias, table);
  }

  const selectList = selectQuery.match(/\bSELECT\b([\s\S]*?)\bFROM\b/i)?.[1] ?? '';
  return splitSqlList(selectList).map((expression) => inferViewColumn(expression, aliasToTable));
}

function inferViewColumn(expression: string, aliasToTable: Map<string, SqlObjectLike>): ColumnLike {
  const alias = expression.match(/\s+AS\s+([A-Za-z0-9_]+)\s*$/i)?.[1]
    ?? expression.match(/\.([A-Za-z0-9_]+)\s*$/)?.[1]
    ?? toPascalCase(expression);
  const sourceRef = expression.match(/\b([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)\b/);
  if (sourceRef && !/\b(COUNT|SUM|AVG|MIN|MAX|ISNULL|COALESCE)\s*\(/i.test(expression)) {
    const table = aliasToTable.get(sourceRef[1]);
    const column = table?.columns.find((candidate) => same(candidate.name, sourceRef[2]));
    if (column) return { ...column, name: alias };
  }

  if (/\bCOUNT\s*\(/i.test(expression)) return { name: alias, type: 'int' };
  const sumRef = expression.match(/\bSUM\s*\(\s*([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)\s*\)/i);
  if (sumRef) {
    const table = aliasToTable.get(sumRef[1]);
    const column = table?.columns.find((candidate) => same(candidate.name, sumRef[2]));
    if (column) return { ...column, name: alias };
  }

  return { name: alias, type: 'string' };
}

function parseSqlType(sqlType: string): Omit<ColumnLike, 'name'> {
  const normalized = sqlType.trim();
  const sized = normalized.match(/^([A-Za-z0-9_]+)\s*\((max|\d+)\)$/i);
  if (sized) {
    return {
      type: sized[1],
      maxLength: sized[2].toLowerCase() === 'max' ? 'max' : Number(sized[2])
    };
  }
  const decimal = normalized.match(/^(decimal|numeric)\s*\((\d+)\s*,\s*(\d+)\)$/i);
  if (decimal) {
    return {
      type: decimal[1],
      precision: Number(decimal[2]),
      scale: Number(decimal[3])
    };
  }
  return { type: normalized };
}

function splitSqlList(value: string): string[] {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

async function findFiles(root: string, predicate: (filePath: string) => boolean): Promise<string[]> {
  const files = [];
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return [];
    throw error;
  }
  for (const entry of entries) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...await findFiles(fullPath, predicate));
    else if (entry.isFile() && predicate(fullPath)) files.push(fullPath);
  }
  return files;
}

function matchScalar(content: string, pattern: RegExp): string | undefined {
  return content.match(pattern)?.[1]?.trim().replace(/^["']|["']$/g, '');
}

function buildStoredProcedurePlan(procedure: any, workspace: WorkspaceSummary, input: PlanInput) {
  const apiName = toPascalCase(input.apiName || stripKnownPrefix(procedure.name));
  const modelName = inferModelName(apiName);
  const commandName = apiName;
  const controllerName = `${modelName}Controller`;
  const route = normalizeRoute(input.route || toKebabCase(apiName));
  const method = (input.method || 'POST').toUpperCase();
  const parameters = Array.isArray(procedure.parameters) ? procedure.parameters as ColumnLike[] : [];
  const modelExists = hasWorkspaceFile(workspace, 'model', modelName);
  const controller = findController(workspace, route, controllerName);
  const warnings = [];

  if (MUTATING_PROC_KEYWORDS.some((keyword) => procedure.name.toLowerCase().includes(keyword))) {
    warnings.push('This procedure name suggests a write operation. Phase 2C supports read-like procedures first; defer mutating APIs unless explicitly approved later.');
  }

  const typeMapping = parameters.map((parameter) => ({
    sqlParam: parameter.name,
    sqlType: describeSqlType(parameter),
    ssdType: mapSqlTypeToSsd(parameter).type,
    source: inferParameterSource(parameter.name),
    direction: parameter.direction ?? 'input',
    validation: mapSqlTypeToSsd(parameter).validation
  }));

  const filesToCreate = [];
  if (!modelExists) {
    filesToCreate.push({
      type: 'model',
      path: `MixedVerbsCRUD/models/${modelName}.mdl.yaml`,
      preview: renderModelYaml(modelName, [])
    });
  }
  filesToCreate.push({
    type: 'command',
    path: `MixedVerbsCRUD/command/${commandName}.cmd.yaml`,
    preview: renderCommandYaml(commandName, procedure.name, modelName, method, parameters)
  });
  filesToCreate.push({
    type: 'httpTest',
    path: `MixedVerbsCRUD/tests/${commandName}.http`,
    preview: renderHttpTest(commandName, route, method)
  });

  const filesToUpdate = [];
  if (controller) {
    filesToUpdate.push({
      type: 'controller',
      path: controller.path,
      change: `Add operation ${commandName} to existing controller ${controller.name}.`
    });
  } else {
    filesToCreate.push({
      type: 'controller',
      path: `MixedVerbsCRUD/controller/${controllerName}.ctl.yaml`,
      preview: renderControllerYaml(controllerName, modelName, route, [commandName])
    });
  }

  return {
    plan: {
      apiName,
      route: `/api/${route}`,
      method,
      sqlObject: `${procedure.schema ?? 'dbo'}.${procedure.name}`,
      filesToCreate,
      filesToUpdate
    },
    typeMapping,
    questions: input.route ? [] : [`I suggested /api/${route}. Confirm this route before file generation.`],
    warnings
  };
}

function renderModelYaml(modelName: string, columns: ColumnLike[]) {
  const lines = [
    `name: ${modelName}`,
    `displayName: "${toDisplayName(modelName)}"`,
    'fields:'
  ];
  if (columns.length === 0) {
    lines.push('  # TODO: confirm response fields for this stored procedure');
  }
  for (const column of columns) {
    const mapped = mapSqlTypeToSsd(column);
    const fieldName = toCamelCase(column.name);
    lines.push(`  ${fieldName}:`);
    lines.push(`    displayName: "${toDisplayName(fieldName)}"`);
    lines.push(`    type: ${mapped.type}`);
    if (mapped.validation) {
      const validation = Object.entries(mapped.validation).filter(([, value]) => value !== undefined);
      if (validation.length > 0) {
        lines.push('    validation:');
        for (const [key, value] of validation) lines.push(`      ${key}: ${value}`);
      }
    }
  }
  return lines.join('\n');
}

function renderQueryYaml(queryName: string, target: string, modelName: string) {
  return [
    `name: ${queryName}`,
    `displayName: "${toDisplayName(queryName)}"`,
    `target: ${target}`,
    `model: ${modelName}`
  ].join('\n');
}

function renderCommandYaml(commandName: string, procedureName: string, modelName: string, method: string, parameters: ColumnLike[]) {
  const lines = [
    `name: ${commandName}`,
    `displayName: "${toDisplayName(commandName)}"`,
    `method: ${method}`,
    `storedProcedure: ${procedureName}`,
    `model: ${modelName}`,
    'parameters:'
  ];
  for (const parameter of parameters) {
    const name = toCamelCase(String(parameter.name).replace(/^@/, ''));
    const mapped = mapSqlTypeToSsd(parameter);
    lines.push(`  ${name}:`);
    if (parameter.direction === 'output') lines.push('    # output parameter');
    lines.push(`    displayName: "${toDisplayName(name)}"`);
    lines.push(`    source: ${inferParameterSource(name)}`);
    lines.push(`    type: ${mapped.type}`);
  }
  if (parameters.length === 0) lines.push('  {}');
  return lines.join('\n');
}

function renderControllerYaml(controllerName: string, displayNameSource: string, route: string, operations: string[]) {
  return [
    `name: ${controllerName}`,
    `displayName: "${toDisplayName(displayNameSource)}"`,
    `route: ${route}`,
    'operations:',
    ...operations.map((operation) => `  - ${operation}`)
  ].join('\n');
}

function renderHttpTest(name: string, route: string, method: string) {
  const upperMethod = method.toUpperCase();
  return [
    `### ${toDisplayName(name)}`,
    `${upperMethod} http://localhost:{{port}}/api/${route}`,
    'Content-Type: application/json',
    '',
    upperMethod === 'GET' ? `### ${toDisplayName(name)} - with OData filter` : '',
    upperMethod === 'GET' ? `${upperMethod} http://localhost:{{port}}/api/${route}?$top=10` : '',
    upperMethod === 'GET' ? 'Content-Type: application/json' : ''
  ].filter(Boolean).join('\n');
}

function findTableOrView(result: unknown, type: SqlObjectType, schema: string, name: string) {
  const tables = result && typeof result === 'object' && 'tables' in result
    ? (result as { tables: any[] }).tables
    : [];
  return tables.find((table) =>
    same(table.name, name)
    && same(table.schema ?? 'dbo', schema)
    && table.type === type
  );
}

function findProcedure(result: unknown, schema: string, name: string) {
  const procedures = result && typeof result === 'object' && 'procedures' in result
    ? (result as { procedures: any[] }).procedures
    : [];
  return procedures.find((procedure) =>
    same(procedure.name, name)
    && same(procedure.schema ?? 'dbo', schema)
  );
}

function hasWorkspaceFile(workspace: WorkspaceSummary, kind: string, name: string) {
  return (workspace.files ?? []).some((file) => file.kind === kind && same(file.name, name));
}

function findController(workspace: WorkspaceSummary, route: string, fallbackName: string) {
  return (workspace.files ?? []).find((file) =>
    file.kind === 'controller'
    && (same(file.route ?? '', route) || same(file.name ?? '', fallbackName))
  );
}

function inferParameterSource(name: string) {
  const lower = name.replace(/^@/, '').toLowerCase();
  if (lower.includes('correlation') || lower.includes('trace')) return 'header';
  if (lower === 'tenantid' || lower === 'tenant_id' || lower === 'orgid' || lower === 'organizationid') return 'path';
  if (lower.includes('filter') || lower.startsWith('is') || lower.includes('status')) return 'query';
  return 'body';
}

function describeSqlType(column: ColumnLike) {
  const type = column.type.toLowerCase();
  if (['decimal', 'numeric'].includes(type) && column.precision) return `${type}(${column.precision},${column.scale ?? 0})`;
  if (['nvarchar', 'varchar', 'char', 'nchar'].includes(type) && column.maxLength) return `${type}(${column.maxLength})`;
  return column.type;
}

function normalizeSqlObjectType(value: string | undefined): SqlObjectType {
  if (value === 'storedProcedure') return value;
  if (value === 'table' || value === 'view') return value;
  throw new Error('sqlObjectType must be table, view, or storedProcedure');
}

function requiredString(value: unknown, name: string) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} is required`);
  return value.trim();
}

function stripKnownPrefix(value: string) {
  return value.replace(/^(vw_|view_|tbl_|usp_|sp_)/i, '');
}

function inferModelName(apiName: string) {
  return singularize(apiName.replace(/^Get/i, '').replace(/^List/i, '').replace(/^Search/i, '') || apiName);
}

function toPascalCase(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function toCamelCase(value: string) {
  const pascal = toPascalCase(value);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function toKebabCase(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function normalizeRoute(value: string) {
  return value.replace(/^\/?api\//i, '').replace(/^\/+|\/+$/g, '') || 'api';
}

function toDisplayName(value: string) {
  return toPascalCase(value).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

function singularize(value: string) {
  if (value.endsWith('ies')) return `${value.slice(0, -3)}y`;
  if (value.endsWith('s') && !value.endsWith('ss')) return value.slice(0, -1);
  return value;
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function same(left: string, right: string) {
  return left.toLowerCase() === right.toLowerCase();
}
