import { isToolError, ToolErrors } from '../errors.mts';
import type { BridgeClient } from '../ipc/bridgeClient.mts';

export const STORED_PROCEDURES_SQL = `
SELECT SCHEMA_NAME(p.schema_id) AS schema_name,
       p.name,
       par.name AS param_name,
       t.name AS param_type,
       par.max_length,
       par.precision,
       par.scale,
       par.is_output
FROM sys.procedures p
LEFT JOIN sys.parameters par ON par.object_id = p.object_id
LEFT JOIN sys.types t ON t.user_type_id = par.user_type_id
ORDER BY SCHEMA_NAME(p.schema_id), p.name, par.parameter_id;
`;

export const TABLES_AND_VIEWS_SQL = `
SELECT SCHEMA_NAME(o.schema_id) AS schema_name,
       o.name AS table_name,
       o.type_desc,
       c.name AS column_name,
       t.name AS column_type,
       c.max_length,
       c.precision,
       c.scale,
       c.is_nullable,
       CASE WHEN pk.column_id IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END AS is_primary_key
FROM sys.objects o
JOIN sys.columns c ON c.object_id = o.object_id
JOIN sys.types t ON t.user_type_id = c.user_type_id
OUTER APPLY (
  SELECT TOP 1 ic.column_id
  FROM sys.indexes i
  JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
  WHERE i.object_id = o.object_id
    AND i.is_primary_key = 1
    AND ic.column_id = c.column_id
) pk
WHERE o.type IN ('U', 'V')
ORDER BY SCHEMA_NAME(o.schema_id), o.name, c.column_id;
`;

export async function listStoredProcedures(bridge: BridgeClient) {
  const connectionResult = await bridge.execute('mssql.getConnections');
  if (isToolError(connectionResult)) {
    return connectionResult;
  }
  if (!hasConnection(connectionResult)) {
    return ToolErrors.noConnection;
  }

  const queryResult = await bridge.execute('mssql.runQuery', [STORED_PROCEDURES_SQL]);
  if (isToolError(queryResult)) {
    return queryResult;
  }

  const proceduresByName = new Map<string, { schema: string; name: string; parameters: unknown[] }>();
  for (const row of extractRows(queryResult)) {
    const name = String(row.name ?? '');
    if (!name) continue;
    const schema = String(row.schema_name ?? 'dbo');
    const key = `${schema}.${name}`;
    if (!proceduresByName.has(key)) {
      proceduresByName.set(key, { schema, name, parameters: [] });
    }
    if (row.param_name) {
      proceduresByName.get(key)?.parameters.push({
        name: row.param_name,
        type: row.param_type,
        maxLength: normalizeSqlMaxLength(row.param_type, row.max_length),
        precision: Number(row.precision ?? 0),
        scale: Number(row.scale ?? 0),
        direction: row.is_output ? 'output' : 'input'
      });
    }
  }

  return { procedures: [...proceduresByName.values()] };
}

export async function listTablesAndViews(bridge: BridgeClient) {
  const connectionResult = await bridge.execute('mssql.getConnections');
  if (isToolError(connectionResult)) {
    return connectionResult;
  }
  if (!hasConnection(connectionResult)) {
    return ToolErrors.noConnection;
  }

  const queryResult = await bridge.execute('mssql.runQuery', [TABLES_AND_VIEWS_SQL]);
  if (isToolError(queryResult)) {
    return queryResult;
  }

  const objectsByName = new Map<string, { schema: string; name: string; type: string; columns: unknown[] }>();
  for (const row of extractRows(queryResult)) {
    const name = String(row.table_name ?? '');
    if (!name) continue;
    const schema = String(row.schema_name ?? 'dbo');
    const key = `${schema}.${name}`;
    if (!objectsByName.has(key)) {
      objectsByName.set(key, {
        schema,
        name,
        type: row.type_desc === 'VIEW' ? 'view' : 'table',
        columns: []
      });
    }
    objectsByName.get(key)?.columns.push({
      name: row.column_name,
      type: row.column_type,
      maxLength: normalizeSqlMaxLength(row.column_type, row.max_length),
      precision: Number(row.precision ?? 0),
      scale: Number(row.scale ?? 0),
      nullable: Boolean(row.is_nullable),
      isPrimaryKey: Boolean(row.is_primary_key)
    });
  }

  return { tables: [...objectsByName.values()] };
}

function normalizeSqlMaxLength(type: unknown, maxLength: unknown): number | 'max' | undefined {
  const raw = Number(maxLength);
  if (raw === -1) return 'max';
  if (!Number.isFinite(raw) || raw <= 0) return undefined;
  const sqlType = String(type ?? '').toLowerCase();
  if (sqlType === 'nvarchar' || sqlType === 'nchar') return raw / 2;
  return raw;
}

function hasConnection(result: unknown): boolean {
  if (Array.isArray(result)) return result.length > 0;
  if (result && typeof result === 'object' && 'result' in result) {
    return hasConnection((result as { result: unknown }).result);
  }
  if (result && typeof result === 'object' && 'connections' in result) {
    return Array.isArray((result as { connections: unknown[] }).connections)
      && (result as { connections: unknown[] }).connections.length > 0;
  }
  return false;
}

function extractRows(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  if (result && typeof result === 'object' && 'rows' in result && Array.isArray((result as { rows: unknown }).rows)) {
    return (result as { rows: Record<string, unknown>[] }).rows;
  }
  if (result && typeof result === 'object' && 'result' in result) {
    return extractRows((result as { result: unknown }).result);
  }
  if (result && typeof result === 'object' && 'recordset' in result && Array.isArray((result as { recordset: unknown }).recordset)) {
    return (result as { recordset: Record<string, unknown>[] }).recordset;
  }
  return [];
}
