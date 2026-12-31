const test = require('node:test');
const assert = require('node:assert/strict');
const { canInviteJob, hasActiveInvite, batchActionOf, batchParseErrorOf } = require('../../libs/utils/ta-batch');

test('batch invite needs an active job with a project and the AI interview stage', () => {
  assert.equal(canInviteJob({ status: 'active', projectId: 'p1' }), true);
  assert.equal(canInviteJob({ status: 'draft', projectId: 'p1' }), false);
  assert.equal(canInviteJob({ status: 'active' }), false);
  assert.equal(canInviteJob({ status: 'active', projectId: 'p1', pipelineConfig: { aiInterview: false } }), false);
});

test('only invites that still work count as already invited', () => {
  const now = Date.parse('2026-12-28T00:00:00Z');
  assert.equal(hasActiveInvite([], now), false);
  assert.equal(hasActiveInvite([{ status: 'invited', expiresAt: '2026-12-29T00:00:00Z' }], now), true);
  assert.equal(hasActiveInvite([{ status: 'invited', expiresAt: '2026-12-27T00:00:00Z' }], now), false);
  assert.equal(hasActiveInvite([{ status: 'canceled', expiresAt: '2026-12-29T00:00:00Z' }], now), false);
});

test('screening failure in this batch is separate from an earlier archive', () => {
  assert.equal(batchActionOf({ stage: 'archived', created: true, sendInvite: true }), 'screeningFailed');
  assert.equal(batchActionOf({ stage: 'archived', created: false, sendInvite: true }), 'archived');
});

test('batch parse failure returns a reason code instead of the server stack', () => {
  const stack = 'Error: resume parse failed: 413 Request Entity Too Large\n    at runner (/server/libs/tasks/parse-resume/index.js:25:11)';
  assert.equal(batchParseErrorOf(new Error(stack)), 'resumeTooLarge');
  assert.equal(batchParseErrorOf(new Error('resume file too large')), 'resumeTooLarge');
  assert.equal(batchParseErrorOf(new Error('resume parse failed: 500 Internal Server Error')), 'parseFailed');
  assert.equal(batchParseErrorOf('任务失败'), 'parseFailed');
});

test('batch only sends an invite when asked, not yet invited, and not past the AI interview', () => {
  assert.equal(batchActionOf({ stage: 'applied', sendInvite: false }), 'joined');
  assert.equal(batchActionOf({ stage: 'applied', sendInvite: true }), 'invite');
  assert.equal(batchActionOf({ stage: 'screening', sendInvite: true }), 'invite');
  assert.equal(batchActionOf({ stage: 'ai_interview', sendInvite: true }), 'invite');
  assert.equal(batchActionOf({ stage: 'ai_interview', sendInvite: true, invited: true }), 'alreadyInvited');
  assert.equal(batchActionOf({ stage: 'offer', sendInvite: true }), 'laterStage');
  assert.equal(batchActionOf({ stage: 'hired', sendInvite: true }), 'laterStage');
});
