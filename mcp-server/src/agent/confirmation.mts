import { randomUUID } from 'node:crypto';

interface PendingConfirmation<TPayload = unknown> {
  id: string;
  toolName: string;
  payload: TPayload;
  createdAt: number;
}

let pendingConfirmation: PendingConfirmation | undefined;

export function stageConfirmation<TPayload>(toolName: string, payload: TPayload) {
  const confirmationId = randomUUID();
  pendingConfirmation = {
    id: confirmationId,
    toolName,
    payload,
    createdAt: Date.now()
  };
  return confirmationId;
}

export function getPendingConfirmation() {
  return pendingConfirmation;
}

export function consumeConfirmation<TPayload>(toolName: string, confirmationId: string) {
  if (!pendingConfirmation) return undefined;
  if (pendingConfirmation.toolName !== toolName) return undefined;
  if (pendingConfirmation.id !== confirmationId) return undefined;

  const payload = pendingConfirmation.payload as TPayload;
  pendingConfirmation = undefined;
  return payload;
}

export function clearPendingConfirmation() {
  pendingConfirmation = undefined;
}
