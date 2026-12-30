const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeInvitePhone, isInvitePhoneReady } = require('../../libs/utils/invite-phone');

test('mainland 11-digit phone gets +86 and a space', () => {
  assert.equal(normalizeInvitePhone('13800138000'), '+86 13800138000');
  assert.equal(normalizeInvitePhone('138-0013-8000'), '+86 13800138000');
  assert.equal(normalizeInvitePhone('8613800138000'), '+86 13800138000');
});

test('already international phone keeps calling code', () => {
  assert.equal(normalizeInvitePhone('+86 13800138000'), '+86 13800138000');
  assert.equal(normalizeInvitePhone('+8613800138000'), '+86 13800138000');
  assert.equal(normalizeInvitePhone('+1 2025550123'), '+1 2025550123');
});

test('phone object from PhoneNumber is normalized', () => {
  assert.equal(normalizeInvitePhone({ code: '86', number: '13800138000' }), '+86 13800138000');
  assert.equal(normalizeInvitePhone({ number: '13800138000' }), '+86 13800138000');
});

test('empty or unrecognized phone is left for later validation', () => {
  assert.equal(normalizeInvitePhone(''), '');
  assert.equal(normalizeInvitePhone(null), '');
  assert.equal(normalizeInvitePhone('12345'), '12345');
});

test('invite phone is ready only after country code is present', () => {
  assert.equal(isInvitePhoneReady('13800138000'), true);
  assert.equal(isInvitePhoneReady('+86 13800138000'), true);
  assert.equal(isInvitePhoneReady('12345'), false);
  assert.equal(isInvitePhoneReady(''), false);
});
