import assert from 'node:assert/strict';
import {
  initialParticipantState,
  isConfirmation,
  isDirectServiceStartRequest,
  isLikelyCreateApiRequest,
  isLikelyPlanApiRequest,
  buildServiceStartPrompt,
  reduceParticipantState
} from '../src/participantFlow.mts';

const tests: { name: string; fn: () => void }[] = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });

test('plan API for a view stays preview-only and returns to idle', () => {
  assert.equal(isLikelyPlanApiRequest('plan api for dbo.vw_ActiveUsersWithOrders'), true);
  assert.equal(isLikelyCreateApiRequest('plan api for dbo.vw_ActiveUsersWithOrders'), false);

  const next = reduceParticipantState(initialParticipantState(), { type: 'planPreviewShown' });
  assert.deepEqual(next, { phase: 'idle' });
});

test('plan API for a table stays preview-only and returns to idle', () => {
  assert.equal(isLikelyPlanApiRequest('plan api for dbo.Users table'), true);

  const next = reduceParticipantState(initialParticipantState(), { type: 'planPreviewShown' });
  assert.deepEqual(next, { phase: 'idle' });
});

test('create API for a view shows preview, asks for write, then asks to start Swagger', () => {
  assert.equal(isLikelyCreateApiRequest('create api for dbo.vw_ActiveUsersWithOrders'), true);

  const afterPreview = reduceParticipantState(initialParticipantState(), {
    type: 'createPreviewShown',
    request: sampleRequest('view', 'dbo', 'vw_ActiveUsersWithOrders')
  });
  assert.deepEqual(afterPreview.phase, 'awaitingFileWriteConfirmation');

  const afterYes = reduceParticipantState(afterPreview, { type: 'writeConfirmed' });
  assert.deepEqual(afterYes.phase, 'writing');

  const afterWrite = reduceParticipantState(afterYes, { type: 'writeSucceeded', apiName: 'ActiveUsersWithOrders' });
  assert.deepEqual(afterWrite, { phase: 'awaitingServiceStartConfirmation', apiName: 'ActiveUsersWithOrders' });
  assert.equal(buildServiceStartPrompt('ActiveUsersWithOrders'), [
    'The API files for **ActiveUsersWithOrders** are written and ready.',
    '',
    'Would you like me to start the API service and open Swagger? Reply **yes** or **no**.'
  ].join('\n'));

  const afterServiceYes = reduceParticipantState(afterWrite, { type: 'serviceStartConfirmed' });
  assert.deepEqual(afterServiceYes, { phase: 'serviceStarting' });

  const afterServiceStarted = reduceParticipantState(afterServiceYes, { type: 'serviceStarted' });
  assert.deepEqual(afterServiceStarted, { phase: 'idle' });
});

test('create API for a table shows preview, asks for write, then asks to start Swagger', () => {
  const afterPreview = reduceParticipantState(initialParticipantState(), {
    type: 'createPreviewShown',
    request: sampleRequest('table', 'dbo', 'Users')
  });
  assert.deepEqual(afterPreview.phase, 'awaitingFileWriteConfirmation');

  const afterYes = reduceParticipantState(afterPreview, { type: 'writeConfirmed' });
  assert.deepEqual(afterYes.phase, 'writing');

  const afterWrite = reduceParticipantState(afterYes, { type: 'writeSucceeded', apiName: 'Users' });
  assert.deepEqual(afterWrite, { phase: 'awaitingServiceStartConfirmation', apiName: 'Users' });
  assert.equal(buildServiceStartPrompt('Users'), [
    'The API files for **Users** are written and ready.',
    '',
    'Would you like me to start the API service and open Swagger? Reply **yes** or **no**.'
  ].join('\n'));
});

test('declining create write returns the conversation to idle', () => {
  const afterPreview = reduceParticipantState(initialParticipantState(), {
    type: 'createPreviewShown',
    request: sampleRequest('view', 'dbo', 'vw_ActiveUsersWithOrders')
  });
  const afterNo = reduceParticipantState(afterPreview, { type: 'writeDeclined' });
  assert.deepEqual(afterNo, { phase: 'idle' });
});

test('declining Swagger returns the conversation to idle', () => {
  const afterPreview = reduceParticipantState(initialParticipantState(), {
    type: 'createPreviewShown',
    request: sampleRequest('view', 'dbo', 'vw_ActiveUsersWithOrders')
  });
  const afterYes = reduceParticipantState(afterPreview, { type: 'writeConfirmed' });
  const afterWrite = reduceParticipantState(afterYes, { type: 'writeSucceeded', apiName: 'ActiveUsersWithOrders' });
  const afterNo = reduceParticipantState(afterWrite, { type: 'serviceStartDeclined' });
  assert.deepEqual(afterNo, { phase: 'idle' });
});

test('confirmed write failure returns the conversation to idle', () => {
  const afterPreview = reduceParticipantState(initialParticipantState(), {
    type: 'createPreviewShown',
    request: sampleRequest('table', 'dbo', 'Users')
  });
  const writing = reduceParticipantState(afterPreview, { type: 'writeConfirmed' });
  const afterFailure = reduceParticipantState(writing, { type: 'writeFailed' });
  assert.deepEqual(afterFailure, { phase: 'idle' });
});

test('service-start failure returns the conversation to idle', () => {
  const afterPreview = reduceParticipantState(initialParticipantState(), {
    type: 'createPreviewShown',
    request: sampleRequest('view', 'dbo', 'vw_ActiveUsersWithOrders')
  });
  const writing = reduceParticipantState(afterPreview, { type: 'writeConfirmed' });
  const awaitingService = reduceParticipantState(writing, { type: 'writeSucceeded', apiName: 'ActiveUsersWithOrders' });
  const afterFailure = reduceParticipantState(awaitingService, { type: 'serviceStartFailed' });
  assert.deepEqual(afterFailure, { phase: 'idle' });
});

test('intent helpers recognize confirmation and service-start prompts', () => {
  assert.equal(isConfirmation('yes'), true);
  assert.equal(isConfirmation('go ahead'), true);
  assert.equal(isDirectServiceStartRequest('start the API service and open swagger'), true);
  assert.equal(isDirectServiceStartRequest('please show swagger'), true);
});

let failures = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`not ok - ${name}`);
    console.error(error);
  }
}

if (failures > 0) process.exitCode = 1;
else console.log(`\n${tests.length} participant flow tests passed.`);

function sampleRequest(sqlObjectType: 'table' | 'view', schema: string, name: string) {
  return {
    sqlObjectType,
    schema,
    name,
    apiName: name.startsWith('vw_') ? 'ActiveUsersWithOrders' : 'Users',
    route: name.startsWith('vw_') ? '/api/active-users-with-orders' : '/api/users',
    method: 'GET'
  };
}
