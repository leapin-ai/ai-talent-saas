'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveEnsureOutcome, summarizeEnsureResults } = require('../../libs/utils/employee-ensure-outcome');
const { matchEmployeeToTenantUser, hasContact } = require('../../libs/utils/employee-user-match');

describe('ensureEmployeeForTenantUser outcome', () => {
  it('skips closed users without unlinking semantics', () => {
    assert.equal(resolveEnsureOutcome({ closedUser: true, noContact: false, matchCount: 1 }), 'skipped_closed_user');
  });

  it('skips users without contact', () => {
    assert.equal(resolveEnsureOutcome({ noContact: true }), 'skipped_no_contact');
    assert.equal(hasContact({ name: 'A' }), false);
  });

  it('links unique name+contact match', () => {
    const employee = { name: '张三', email: 'a@x.com', phone: null, tenantUserId: null };
    const user = { name: '张三', email: 'A@x.com', status: 'open' };
    assert.equal(matchEmployeeToTenantUser(employee, user), true);
    assert.equal(resolveEnsureOutcome({ matchCount: 1, createIfMissing: true }), 'linked');
  });

  it('conflicts on multiple matches; unmatched when create disabled', () => {
    assert.equal(resolveEnsureOutcome({ matchCount: 2 }), 'conflict');
    assert.equal(resolveEnsureOutcome({ matchCount: 0, createIfMissing: false }), 'unmatched');
    assert.equal(resolveEnsureOutcome({ matchCount: 0, createIfMissing: true }), 'created');
  });

  it('already linked short-circuits', () => {
    assert.equal(resolveEnsureOutcome({ alreadyLinked: true, matchCount: 5 }), 'already_linked');
  });
});

describe('summarizeEnsureResults', () => {
  it('counts statuses for UI copy', () => {
    const summary = summarizeEnsureResults([
      { status: 'created' },
      { status: 'linked' },
      { status: 'skipped_no_contact' },
      { status: 'skipped_no_contact' },
      { status: 'conflict' },
      { status: 'weird' }
    ]);
    assert.equal(summary.created, 1);
    assert.equal(summary.linked, 1);
    assert.equal(summary.skipped_no_contact, 2);
    assert.equal(summary.conflict, 1);
    assert.equal(summary.other, 1);
  });
});
