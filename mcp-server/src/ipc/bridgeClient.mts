import { ToolErrors } from '../errors.mts';

export interface BridgeClient {
  waitUntilReady(): Promise<boolean>;
  execute(command: string, args?: unknown[]): Promise<unknown>;
}

export interface BridgeClientOptions {
  baseUrl?: string;
  attempts?: number;
  intervalMs?: number;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export function createBridgeClient(options: BridgeClientOptions = {}): BridgeClient {
  const baseUrl = options.baseUrl ?? 'http://127.0.0.1:47291';
  const attempts = options.attempts ?? 10;
  const intervalMs = options.intervalMs ?? 500;
  const requestTimeoutMs = options.requestTimeoutMs ?? 15000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let ready = false;

  async function waitUntilReady(): Promise<boolean> {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = await fetchWithTimeout(`${baseUrl}/ping`);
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
        const response = await fetchWithTimeout(`${baseUrl}/execute`, {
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
        return ToolErrors.bridgeTimeout;
      }
    }
  };

  async function fetchWithTimeout(input: string, init?: RequestInit) {
    const controller = new AbortController();
    const controllerTimer = setTimeout(() => controller.abort(), requestTimeoutMs);
    const timeoutPromise = new Promise<Response>((_, reject) => {
      const timeoutTimer = setTimeout(() => reject(new Error(`Request timed out after ${requestTimeoutMs}ms`)), requestTimeoutMs);
      void timeoutTimer;
    });
    try {
      return await Promise.race([
        fetchImpl(input, {
          ...init,
          signal: controller.signal
        }),
        timeoutPromise
      ]);
    } catch (error) {
      if ((error as { name?: string }).name === 'AbortError') {
        throw new Error(`Request timed out after ${requestTimeoutMs}ms`);
      }
      throw error;
    } finally {
      clearTimeout(controllerTimer);
    }
  }
}
