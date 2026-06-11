export interface TemplateColumn {
  name: string;
  type: string;
  maxLength?: number | 'max';
  precision?: number;
  scale?: number;
  direction?: string;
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

export function renderModelYaml(modelName: string, columns: TemplateColumn[]) {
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

export function renderQueryYaml(queryName: string, target: string, modelName: string) {
  return [
    `name: ${queryName}`,
    `displayName: "${toDisplayName(queryName)}"`,
    `target: ${target}`,
    `model: ${modelName}`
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
