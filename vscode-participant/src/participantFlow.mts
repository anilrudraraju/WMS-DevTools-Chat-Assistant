export interface PendingApiWriteRequest {
  sqlObjectType: string;
  schema: string;
  name: string;
  apiName?: string;
  route?: string;
  method?: string;
}

export type ParticipantState =
  | { phase: 'idle' }
  | { phase: 'awaitingFileWriteConfirmation'; request: PendingApiWriteRequest }
  | { phase: 'writing'; request: PendingApiWriteRequest }
  | { phase: 'awaitingServiceStartConfirmation'; apiName: string }
  | { phase: 'serviceStarting' };

export type ParticipantEvent =
  | { type: 'planPreviewShown' }
  | { type: 'createPreviewShown'; request: PendingApiWriteRequest }
  | { type: 'writeConfirmed' }
  | { type: 'writeDeclined' }
  | { type: 'writeFailed' }
  | { type: 'writeSucceeded'; apiName: string }
  | { type: 'serviceStartConfirmed' }
  | { type: 'serviceStartDeclined' }
  | { type: 'serviceStarted' }
  | { type: 'serviceStartFailed' };

export function initialParticipantState(): ParticipantState {
  return { phase: 'idle' };
}

export function reduceParticipantState(state: ParticipantState, event: ParticipantEvent): ParticipantState {
  switch (event.type) {
    case 'planPreviewShown':
    case 'writeDeclined':
    case 'writeFailed':
    case 'serviceStartDeclined':
    case 'serviceStarted':
    case 'serviceStartFailed':
      return { phase: 'idle' };
    case 'createPreviewShown':
      return { phase: 'awaitingFileWriteConfirmation', request: event.request };
    case 'writeConfirmed':
      return state.phase === 'awaitingFileWriteConfirmation'
        ? { phase: 'writing', request: state.request }
        : state;
    case 'writeSucceeded':
      return { phase: 'awaitingServiceStartConfirmation', apiName: event.apiName };
    case 'serviceStartConfirmed':
      return { phase: 'serviceStarting' };
    default: {
      const _exhaustive: never = event;
      return state;
    }
  }
}

export function isConfirmation(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  return [
    'yes', 'y', 'yes please', 'go ahead', 'do it',
    'start it', 'run it', 'start', 'run', 'ok', 'okay',
    'sure', 'yep', 'yup', 'absolutely', 'please do'
  ].some((phrase) => lower === phrase || lower.startsWith(phrase + ' '));
}

export function isNegation(prompt: string): boolean {
  const lower = prompt.trim().toLowerCase();
  return /^(no|nope|nah|cancel|skip|not now|don't|dont)\b/.test(lower);
}

export function isDirectServiceStartRequest(prompt: string): boolean {
  return /\b(start|run|launch|open|show)\b.{0,40}\b(api service|service|swagger|swaggerui)\b/i.test(prompt)
    || /\b(swagger|api service)\b.{0,20}\b(start|run|launch|open|show)\b/i.test(prompt);
}

export function isLikelyCreateApiRequest(prompt: string): boolean {
  return /\bcreate\b.{0,30}\b(api|endpoint|controller|swagger)\b/i.test(prompt);
}

export function isLikelyPlanApiRequest(prompt: string): boolean {
  return /\bplan\b.{0,30}\b(api|endpoint|controller|swagger)\b/i.test(prompt);
}

export function buildServiceStartPrompt(apiName: string): string {
  return `The API files for **${apiName}** are written and ready.\n\n` +
    'Would you like me to start the API service and open Swagger? Reply **yes** or **no**.';
}
