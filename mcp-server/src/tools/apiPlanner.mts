import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BridgeClient } from '../ipc/bridgeClient.mts';
import { isToolError } from '../errors.mts';
import { IGNORED_DIRS, readWorkspaceFiles } from './fileSystem.mts';
import { listStoredProcedures, listTablesAndViews } from './introspection.mts';
import {
  mapSqlTypeToSsd,
  renderCommandYaml,
  renderControllerYaml,
  renderHttpTest,
  renderModelYaml,
  renderQueryYaml,
  toPascalCase
} from '../templates/apiTemplates.mts';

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
  isPrimaryKey?: boolean;
  checkConstraint?: string;
}

interface SqlObjectLike {
  schema: string;
  name: string;
  type: 'table' | 'view';
  columns: ColumnLike[];
  source?: 'database' | 'workspace';
  fallbackWarnings?: string[];
}

interface StoredProcedureLike {
  schema: string;
  name: string;
  parameters: ColumnLike[];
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
    const workspaceProcedure = await readStoredProcedureFromWorkspace(workspaceRoot, schema, name);
    if (workspaceProcedure) {
      return buildStoredProcedurePlan(workspaceProcedure, workspace, input);
    }

    const procedures = await listStoredProcedures(bridge);
    if (isToolError(procedures)) {
      return {
        plan: null,
        typeMapping: [],
        questions: [],
        warnings: [
          procedures.message,
          `No matching stored procedure SQL file was found in the workspace Database folder for ${schema}.${name}.`
        ]
      };
    }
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

  const workspaceFallback = await readSqlObjectFromWorkspace(workspaceRoot, sqlObjectType, schema, name);
  if (workspaceFallback) {
    return buildTableOrViewPlan(workspaceFallback, workspace, input);
  }

  const objects = await listTablesAndViews(bridge);
  if (isToolError(objects)) {
    return {
      plan: null,
      typeMapping: [],
      questions: [],
      warnings: [
        objects.message,
        `No matching ${sqlObjectType} YAML was found in the workspace Database folder for ${schema}.${name}.`
      ]
    };
  }
  const sqlObject = findTableOrView(objects, sqlObjectType, schema, name);
  if (!sqlObject) {
    return {
      plan: null,
      typeMapping: [],
      questions: [],
      warnings: [`${capitalize(sqlObjectType)} ${schema}.${name} was not found in the active database connection.`]
    };
  }
  return buildTableOrViewPlan(sqlObject, workspace, input);
}

export { mapSqlTypeToSsd };

function buildTableOrViewPlan(sqlObject: SqlObjectLike, workspace: WorkspaceSummary, input: PlanInput) {
  const apiName = toPascalCase(input.apiName || stripKnownPrefix(sqlObject.name));
  const modelName = apiName;
  const queryName = apiName.startsWith('Get') ? apiName : `Get${apiName}`;
  const controllerName = `${modelName}Controller`;
  const route = normalizeRoute(input.route || toKebabCase(apiName));
  const method = (input.method || 'GET').toUpperCase();
  const columns = Array.isArray(sqlObject.columns) ? sqlObject.columns as ColumnLike[] : [];
  const existingModel = findWorkspaceFile(workspace, 'model', modelName);
  const modelExists = Boolean(existingModel);
  const controller = findController(workspace, route, controllerName);
  const typeMapping = columns.map((column) => ({
    sqlField: column.name,
    sqlType: describeSqlType(column),
    ssdType: mapSqlTypeToSsd(column).type,
    validation: mapSqlTypeToSsd(column).validation,
    nullable: column.nullable ?? undefined,
    source: sqlObject.source ?? 'database'
  }));

  const modelFilePath = existingModel?.path ?? `MixedVerbsCRUD/models/${modelName}.mdl.yaml`;
  const queryFilePath = `MixedVerbsCRUD/query/${queryName}.qry.yaml`;
  const relModelPath = relativeModelPath(queryFilePath, modelFilePath);

  const filesToCreate = [];
  if (!modelExists) {
    filesToCreate.push({
      type: 'model',
      path: modelFilePath,
      preview: renderModelYaml(modelName, columns, sqlObject.type, sqlObject.name)
    });
  }
  filesToCreate.push({
    type: 'query',
    path: queryFilePath,
    preview: renderQueryYaml(queryName, sqlObject.name, relModelPath)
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
      sqlObjectType: sqlObject.type,
      route: `/api/${route}`,
      method,
      sqlObject: `${sqlObject.schema ?? 'dbo'}.${sqlObject.name}`,
      source: sqlObject.source ?? 'database',
      steps: buildTableOrViewSteps(sqlObject, modelExists, controller, method, route),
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
  const databaseRoots = await findDatabaseRoots(workspaceRoot);
  for (const databaseRoot of databaseRoots) {
    const tables = await readTablesFromWorkspace(databaseRoot);
    if (sqlObjectType === 'table') {
      const table = tables.find((candidate) => same(candidate.name, name) && same(candidate.schema, schema));
      if (table) {
        return {
          ...table,
          source: 'workspace',
          fallbackWarnings: ['Live DB introspection is unavailable, so this plan was inferred from SQL Service Designer table YAML files.']
        };
      }
      continue;
    }

    const view = await readViewFromWorkspace(databaseRoot, schema, name, tables);
    if (view) {
      return {
        ...view,
        source: 'workspace',
        fallbackWarnings: [
          'Live DB introspection was skipped because a matching workspace YAML definition was found.',
          'This plan is inferred from the SQL Service Designer changelog YAML files and should match the checked-in view definition.'
        ]
      };
    }
  }
  return undefined;
}

/**
 * Reads all CHECK constraint SQL files for a given table name.
 * Returns a Map of column name (lowercase) to raw CHECK expression.
 * Skips complex constraints (OR, LIKE, string literals); those are handled
 * at render time by parseSimpleCheck in apiTemplates.
 */
async function readCheckConstraintsForTable(
  databaseRoot: string,
  tableName: string
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  // Search recursively so the SqlServiceDesignerTestDB/ intermediate folder is handled automatically
  const files = await findFiles(databaseRoot, (filePath) => {
    const normalized = filePath.replaceAll(path.sep, '/');
    const base = path.basename(filePath);
    return normalized.includes('/Check Constraints/')
      && base.endsWith('.sql')
      && base.toLowerCase().startsWith(`${tableName.toLowerCase()}.`);
  });
  for (const filePath of files) {
    const content = await fs.readFile(filePath, 'utf8');
    // Extract expression from: ADD CONSTRAINT [...] CHECK (expression);
    // Use [^;]+ to avoid crossing the statement terminator, greedy to grab outer parens
    const match = content.match(/ADD\s+CONSTRAINT\s+\[[^\]]+\]\s+CHECK\s*\(([^;]+)\)\s*;/i);
    if (!match) continue;
    const expression = match[1].trim();
    // Determine which column this constraint targets (first bracketed identifier before a comparator)
    const colMatch = expression.match(/^\s*\[?([A-Za-z0-9_]+)\]?\s*[><!=]/);
    if (colMatch) {
      result.set(colMatch[1].toLowerCase(), expression);
    }
  }
  return result;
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
    if (!table) continue;
    // Attach CHECK constraint text to matching columns (for minValue/maxValue in model)
    const constraints = await readCheckConstraintsForTable(databaseRoot, table.name);
    for (const column of table.columns) {
      const expr = constraints.get(column.name.toLowerCase());
      if (expr) column.checkConstraint = expr;
    }
    tables.push(table);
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
      nullable: !/^\s*nullable:\s*false\s*$/m.test(block),
      isPrimaryKey: /^\s*primaryKey:\s*true\s*$/m.test(block)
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
  const normalized = stripWrappingFunctions(expression);
  const alias = expression.match(/\s+AS\s+([A-Za-z0-9_]+)\s*$/i)?.[1]
    ?? expression.match(/\.([A-Za-z0-9_]+)\s*$/)?.[1]
    ?? toPascalCase(expression);
  const aggregate = inferAggregateColumn(normalized, alias, aliasToTable);
  if (aggregate) return aggregate;
  const sourceRef = normalized.match(/\b([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)\b/);
  if (sourceRef) {
    const table = aliasToTable.get(sourceRef[1]);
    const column = table?.columns.find((candidate) => same(candidate.name, sourceRef[2]));
    if (column) return { ...column, name: alias, nullable: column.nullable };
  }

  if (/\b(ISNULL|COALESCE)\s*\(/i.test(expression)) {
    return { name: alias, type: 'string', nullable: false };
  }

  return { name: alias, type: 'string', nullable: true };
}

function inferAggregateColumn(expression: string, alias: string, aliasToTable: Map<string, SqlObjectLike>): ColumnLike | undefined {
  // COUNT maps to int (Rule 7)
  if (/\bCOUNT\s*\(/i.test(expression)) return { name: alias, type: 'int', nullable: false };

  const aggregateMatch = expression.match(/\b(AVG|SUM|MAX|MIN)\s*\(\s*([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)\s*\)/i);
  if (!aggregateMatch) return undefined;

  const aggregate = aggregateMatch[1].toUpperCase();

  // SUM maps to decimal(38, 2) regardless of source column type (Rule 7)
  if (aggregate === 'SUM') {
    return { name: alias, type: 'decimal', precision: 38, scale: 2, nullable: true };
  }

  // AVG maps to decimal(38, 6) (Rule 7)
  if (aggregate === 'AVG') {
    return { name: alias, type: 'decimal', precision: 38, scale: 6, nullable: true };
  }

  // MIN/MAX inherit source column type
  const table = aliasToTable.get(aggregateMatch[2]);
  const column = table?.columns.find((candidate) => same(candidate.name, aggregateMatch[3]));
  if (!column) return undefined;

  return { ...column, name: alias, nullable: column.nullable };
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

async function findDatabaseRoots(workspaceRoot: string): Promise<string[]> {
  const roots: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(workspaceRoot, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return [];
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (IGNORED_DIRS.has(entry.name)) continue;

    const fullPath = path.join(workspaceRoot, entry.name);
    if (entry.name === 'Database') {
      roots.push(fullPath);
      continue;
    }

    roots.push(...await findDatabaseRoots(fullPath));
  }

  return roots;
}

function matchScalar(content: string, pattern: RegExp): string | undefined {
  return content.match(pattern)?.[1]?.trim().replace(/^["']|["']$/g, '');
}

function stripWrappingFunctions(expression: string) {
  return expression
    .replace(/^\s*ISNULL\s*\(\s*/i, '')
    .replace(/^\s*COALESCE\s*\(\s*/i, '')
    .replace(/,\s*0\s*\)\s*$/i, '')
    .replace(/\)\s*$/i, '')
    .trim();
}

function buildTableOrViewSteps(
  sqlObject: SqlObjectLike,
  modelExists: boolean,
  controller: { path: string; name?: string } | undefined,
  method: string,
  route: string
) {
  return [
    `Matched ${sqlObject.source ?? 'database'} definition for ${sqlObject.schema}.${sqlObject.name}.`,
    `Mapped ${sqlObject.columns.length} output field(s) from the SQL object definition.`,
    modelExists
      ? 'Reused the existing model file in the workspace.'
      : 'Prepared a new model file preview.',
    controller
      ? `Will update the existing controller at ${controller.path}.`
      : 'Prepared a new controller file preview.',
    `Prepared a ${method} endpoint at /api/${route}.`
  ];
}

async function readStoredProcedureFromWorkspace(
  workspaceRoot: string,
  schema: string,
  name: string
): Promise<StoredProcedureLike | undefined> {
  const databaseRoots = await findDatabaseRoots(workspaceRoot);
  for (const databaseRoot of databaseRoots) {
    const procedureFiles = await findFiles(databaseRoot, (filePath) =>
      filePath.replaceAll(path.sep, '/').includes('/Structure/Programmability/Stored Procedures/')
      && filePath.endsWith('.sql')
      && !filePath.replaceAll(path.sep, '/').includes('/Changesets/')
    );

    for (const filePath of procedureFiles) {
      const content = await fs.readFile(filePath, 'utf8');
      const procedure = parseStoredProcedureSql(content);
      if (!procedure || !same(procedure.schema, schema) || !same(procedure.name, name)) continue;
      return {
        ...procedure,
        source: 'workspace',
        fallbackWarnings: [
          'Live DB introspection was skipped because a matching workspace SQL definition was found.',
          'This plan is inferred from the checked-in stored procedure SQL file and should match the workspace definition.'
        ]
      };
    }
  }

  return undefined;
}

function parseStoredProcedureSql(content: string): StoredProcedureLike | undefined {
  const definitionMatch = content.match(/CREATE\s+OR\s+ALTER\s+PROCEDURE\s+([A-Za-z0-9_.\[\]]+)\s*([\s\S]*?)\bAS\b/i);
  if (!definitionMatch) return undefined;

  const rawName = definitionMatch[1].replace(/[\[\]]/g, '');
  const parts = rawName.split('.');
  const name = parts.pop() ?? rawName;
  const schema = parts.pop() ?? 'dbo';
  const signature = definitionMatch[2];
  const parameters: ColumnLike[] = [];

  for (const rawLine of signature.split(/\r?\n/)) {
    const line = rawLine.replace(/--.*$/, '').trim().replace(/,$/, '').trim();
    if (!line.startsWith('@')) continue;

    const parameterMatch = line.match(/^(@[A-Za-z0-9_]+)\s+(.+?)(?:\s+(OUTPUT|OUT))?$/i);
    if (!parameterMatch) continue;

    const declaration = parameterMatch[2].replace(/\s*=\s*[^,]+$/i, '').trim();
    const parsedType = parseSqlType(declaration);
    parameters.push({
      name: parameterMatch[1],
      type: parsedType.type,
      maxLength: parsedType.maxLength,
      precision: parsedType.precision,
      scale: parsedType.scale,
      direction: parameterMatch[3] ? 'output' : 'input'
    });
  }

  return {
    schema,
    name,
    parameters
  };
}

function buildStoredProcedureSteps(
  procedure: StoredProcedureLike,
  modelExists: boolean,
  controller: { path: string; name?: string } | undefined,
  method: string,
  route: string
) {
  const inputCount = procedure.parameters.filter((parameter) => (parameter.direction ?? 'input') !== 'output').length;
  const outputCount = procedure.parameters.length - inputCount;
  return [
    `Matched ${procedure.source ?? 'database'} definition for ${procedure.schema}.${procedure.name}.`,
    outputCount > 0
      ? `Mapped ${inputCount} input parameter(s) and ${outputCount} output parameter(s) from the SQL procedure signature.`
      : `Mapped ${inputCount} input parameter(s) from the SQL procedure signature.`,
    modelExists
      ? 'Reused the existing model file in the workspace.'
      : 'Prepared a new model file preview.',
    controller
      ? `Will update the existing controller at ${controller.path}.`
      : 'Prepared a new controller file preview.',
    `Prepared a ${method} endpoint at /api/${route}.`
  ];
}

function buildStoredProcedurePlan(procedure: StoredProcedureLike, workspace: WorkspaceSummary, input: PlanInput) {
  const apiName = toPascalCase(input.apiName || stripKnownPrefix(procedure.name));
  const modelName = inferModelName(apiName);
  const commandName = apiName;
  const controllerName = `${modelName}Controller`;
  const route = normalizeRoute(input.route || toKebabCase(apiName));
  const method = (input.method || 'POST').toUpperCase();
  const parameters = Array.isArray(procedure.parameters) ? procedure.parameters as ColumnLike[] : [];
  const existingModel = findWorkspaceFile(workspace, 'model', modelName);
  const modelExists = Boolean(existingModel);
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
      preview: renderModelYaml(modelName, [], 'table', procedure.name)
    });
  }
  filesToCreate.push({
    type: 'command',
    path: `MixedVerbsCRUD/command/${commandName}.cmd.yaml`,
    preview: renderCommandYaml(commandName, procedure.name, modelName, method, parameters, inferParameterSource)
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
      source: procedure.source ?? 'database',
      steps: buildStoredProcedureSteps(procedure, modelExists, controller, method, route),
      filesToCreate,
      filesToUpdate
    },
    typeMapping,
    questions: input.route ? [] : [`I suggested /api/${route}. Confirm this route before file generation.`],
    warnings: [
      ...(procedure.fallbackWarnings ?? []),
      ...warnings
    ]
  };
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

function findWorkspaceFile(workspace: WorkspaceSummary, kind: string, name: string) {
  return (workspace.files ?? []).find((file) => {
    if (file.kind !== kind) return false;
    if (file.name && same(file.name, name)) return true;
    const baseName = path.posix.basename(file.path).replace(/\.(mdl|cmd|qry|ctl)\.yaml$/i, '');
    return same(baseName, name) || same(baseName, `${name}Model`);
  });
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

function singularize(value: string) {
  if (value.endsWith('ies')) return `${value.slice(0, -3)}y`;
  if (value.endsWith('s') && !value.endsWith('ss')) return value.slice(0, -1);
  return value;
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Compute a POSIX-style relative path from a query file to the model file. */
function relativeModelPath(queryFilePath: string, modelFilePath: string): string {
  const queryDir = path.posix.dirname(queryFilePath.replaceAll(path.sep, '/'));
  const modelNorm = modelFilePath.replaceAll(path.sep, '/');
  const rel = path.posix.relative(queryDir, modelNorm);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function same(left: string, right: string) {
  return left.toLowerCase() === right.toLowerCase();
}
