export const ToolErrors = {
  noConnection: {
    error: 'NO_CONNECTION',
    message: 'No active SQL Server connection. Please connect using the MSSQL extension first.'
  },
  bridgeNotReady: {
    error: 'BRIDGE_NOT_READY',
    message: 'Extension host not ready yet. Please try again in a moment.'
  },
  bridgeTimeout: {
    error: 'BRIDGE_TIMEOUT',
    message: 'Bridge request timed out before the extension host responded.'
  }
} as const;

export function isToolError(value: unknown): value is { error: string; message: string } {
  return Boolean(value && typeof value === 'object' && 'error' in value && 'message' in value);
}
