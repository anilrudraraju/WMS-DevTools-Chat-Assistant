import { isToolError, ToolErrors } from '../errors.mts';
import type { BridgeClient } from '../ipc/bridgeClient.mts';

export const STORED_PROCEDURES_SQL = `
SELECT p.name, par.name AS param_name, t.name AS param_type,
       par.is_output
FROM sys.procedures p
LEFT JOIN sys.parameters par ON par.object_id = p.object_id
LEFT JOIN sys.types t ON t.user_type_id = par.user_type_id
ORDER BY p.name, par.parameter_id;
`;

export const TABLES_AND_VIEWS_SQL = `
SELECT o.name AS table_name, o.type_desc,
       c.name AS column_name, t.name AS column_type,
       c.is_nullable
FROM sys.objects o
JOIN sys.columns c ON c.object_id = o.object_id
JOIN sys.types t ON t.user_type_id = c.user_type_id
WHERE o.type IN ('U', 'V')
ORDER BY o.name, c.column_id;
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

  const proceduresByName = new Map<string, { name: string; parameters: unknown[] }>();
  for (const row of extractRows(queryResult)) {
    const name = String(row.name ?? '');
    if (!name) continue;
    if (!proceduresByName.has(name)) {
      proceduresByName.set(name, { name, parameters: [] });
    }
    if (row.param_name) {
      proceduresByName.get(name)?.parameters.push({
        name: row.param_name,
        type: row.param_type,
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

  const objectsByName = new Map<string, { name: string; type: string; columns: unknown[] }>();
  for (const row of extractRows(queryResult)) {
    const name = String(row.table_name ?? '');
    if (!name) continue;
    if (!objectsByName.has(name)) {
      objectsByName.set(name, {
        name,
        type: row.type_desc === 'VIEW' ? 'view' : 'table',
        columns: []
      });
    }
    objectsByName.get(name)?.columns.push({
      name: row.column_name,
      type: row.column_type,
      nullable: Boolean(row.is_nullable)
    });
  }

  return { tables: [...objectsByName.values()] };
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
