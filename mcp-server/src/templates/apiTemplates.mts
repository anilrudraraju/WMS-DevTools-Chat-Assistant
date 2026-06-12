export interface TemplateColumn {
  name: string;
  type: string;
  maxLength?: number | 'max';
  precision?: number;
  scale?: number;
  direction?: string;
  isPrimaryKey?: boolean;
  checkConstraint?: string;
}

export function mapSqlTypeToSsd(column: TemplateColumn) {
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

export function renderModelYaml(
  modelName: string,
  columns: TemplateColumn[],
  sourceType: 'table' | 'view' = 'table',
  sourceName = modelName
) {
  const lines = [
    'displayName: ""',
    'description: ""',
    'dbSource:',
    `  type: ${sourceType}`,
    `  name: ${sourceName}`,
    'fields:'
  ];
  if (columns.length === 0) {
    lines.push('  # TODO: confirm response fields for this stored procedure');
  }
  let viewKeyAssigned = false;
  for (const column of columns) {
    const mapped = mapSqlTypeToSsd(column);
    const fieldName = column.name;
    const isKey = sourceType === 'view'
      ? column.isPrimaryKey === true && !viewKeyAssigned
      : column.isPrimaryKey === true;
    if (isKey && sourceType === 'view') viewKeyAssigned = true;
    lines.push(`  ${fieldName}:`);
    lines.push(`    type: ${mapped.type}`);
    lines.push('    description: ""');
    lines.push(`    dbName: ${column.name}`);
    lines.push(`    isKey: ${isKey}`);
    // Gather all validation entries before emitting so we only write the block if non-empty
    const validationLines: string[] = [];
    if (mapped.validation) {
      if (typeof mapped.validation.maxLength === 'number') validationLines.push(`      maxLength: ${mapped.validation.maxLength}`);
      if (typeof mapped.validation.precision === 'number') validationLines.push(`      precision: ${mapped.validation.precision}`);
      if (typeof mapped.validation.scale === 'number') validationLines.push(`      scale: ${mapped.validation.scale}`);
    }
    if (column.checkConstraint) {
      const check = parseSimpleCheck(column.checkConstraint, column.name);
      if (check.minValue !== undefined) validationLines.push(`      minValue: ${check.minValue}`);
      if (check.maxValue !== undefined) validationLines.push(`      maxValue: ${check.maxValue}`);
    }
    if (validationLines.length > 0) {
      lines.push('    validation:');
      lines.push(...validationLines);
    }
  }
  return lines.join('\n');
}

export function renderQueryYaml(queryName: string, target: string, modelPath: string) {
  return [
    'displayName: ""',
    'description: ""',
    `target: ${target}`,
    `model: ${modelPath}`
  ].join('\n');
}

export function renderCommandYaml(
  commandName: string,
  procedureName: string,
  modelName: string,
  method: string,
  parameters: TemplateColumn[],
  inferParameterSource: (name: string) => string
) {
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

export function renderControllerYaml(controllerName: string, displayNameSource: string, route: string, operations: string[]) {
  return [
    `name: ${controllerName}`,
    `displayName: "${toDisplayName(displayNameSource)}"`,
    'description: ""',
    'type: web',
    `route: ${route}`,
    'operations:',
    ...operations.map((operation) => `  - ${operation}`)
  ].join('\n');
}

export function renderHttpTest(name: string, route: string, method: string) {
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

export function toDisplayName(value: string) {
  return toPascalCase(value).replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

export function toCamelCase(value: string) {
  const pascal = toPascalCase(value);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

export function toPascalCase(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/**
 * Parses ONLY simple numeric range CHECK constraints. Returns {} for complex ones.
 *
 * Handles:
 *   [col] >= X AND [col] <= Y returns { minValue: X, maxValue: Y }
 *   [col] >= X returns { minValue: X }
 *   [col] <= Y returns { maxValue: Y }
 *   [col] > X / [col] < Y returns { minValue: X } / { maxValue: Y }
 *
 * Skips (returns {}):
 *   OR-lists, LIKE patterns, string literals, multi-column or function checks
 */
function parseSimpleCheck(
  check: string,
  colName: string
): { minValue?: number; maxValue?: number } {
  const c = check.replace(/[\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\bOR\b/i.test(c)) return {};
  if (/\bLIKE\b/i.test(c)) return {};
  if (/'[^']*'/.test(c)) return {};

  const result: { minValue?: number; maxValue?: number } = {};
  const col = colName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const geq = new RegExp(`${col}\\s*>=\\s*(-?\\d+(?:\\.\\d+)?)`, 'i').exec(c);
  const gt  = new RegExp(`${col}\\s*>\\s*(-?\\d+(?:\\.\\d+)?)`, 'i').exec(c);
  const leq = new RegExp(`${col}\\s*<=\\s*(-?\\d+(?:\\.\\d+)?)`, 'i').exec(c);
  const lt  = new RegExp(`${col}\\s*<\\s*(-?\\d+(?:\\.\\d+)?)`, 'i').exec(c);

  if (geq) result.minValue = Number(geq[1]);
  else if (gt) result.minValue = Number(gt[1]);
  if (leq) result.maxValue = Number(leq[1]);
  else if (lt) result.maxValue = Number(lt[1]);

  return result;
}
