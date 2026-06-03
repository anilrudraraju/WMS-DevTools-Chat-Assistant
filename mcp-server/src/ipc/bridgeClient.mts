import { ToolErrors } from '../errors.mts';

export interface BridgeClient {
  waitUntilReady(): Promise<boolean>;
  execute(command: string, args?: unknown[]): Promise<unknown>;
}

export interface BridgeClientOptions {
  baseUrl?: string;
  attempts?: number;
  intervalMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export function createBridgeClient(options: BridgeClientOptions = {}): BridgeClient {
  const baseUrl = options.baseUrl ?? 'http://127.0.0.1:47291';
  const attempts = options.attempts ?? 10;
  const intervalMs = options.intervalMs ?? 500;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let ready = false;

  async function waitUntilReady(): Promise<boolean> {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = await fetchImpl(`${baseUrl}/ping`);
        if (response.ok) {
          ready = true;
          return true;
        }
      } catch {
        // Keep polling until attempts are exhausted.
      }
      await sleep(intervalMs);
    }
    ready = false;
    return false;
  }

  return {
    waitUntilReady,
    async execute(command: string, args: unknown[] = []): Promise<unknown> {
      if (!ready && !(await waitUntilReady())) {
        return ToolErrors.bridgeNotReady;
      }

      try {
        const response = await fetchImpl(`${baseUrl}/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ command, args })
        });
        if (!response.ok) {
          return ToolErrors.bridgeNotReady;
        }
        return response.json();
      } catch {
        ready = false;
        return ToolErrors.bridgeNotReady;
      }
    }
  };
}
