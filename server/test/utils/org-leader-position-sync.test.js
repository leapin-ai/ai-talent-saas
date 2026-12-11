'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveOrgLeaderEmployees, buildLeaderLookupMaps } = require('../../libs/utils/resolve-org-leader-employees');

/** 与 setOrgLeaderPosition 相同的 leaderUserSync 判定 */
const decideLeaderUserSync = ({ nextPositionId, resolved }) => {
  if (resolved.status === 'single' && resolved.employees[0]?.tenantUserId) {
    return 'synced';
  }
  if (resolved.status === 'multiple') {
    return 'skipped_ambiguous';
  }
  if (nextPositionId) {
    return 'skipped_empty';
  }
  return 'cleared_position';
};

describe('setOrgLeaderPosition sync flags', () => {
  it('synced when single holder has tenantUserId', () => {
    const lookup = buildLeaderLookupMaps([
      { id: 'e1', name: 'A', tenantUserId: 'u1', options: { position: '9' } }
    ]);
    const resolved = resolveOrgLeaderEmployees({ options: { leaderPositionId: '9' } }, lookup);
    assert.equal(decideLeaderUserSync({ nextPositionId: '9', resolved }), 'synced');
  });

  it('skipped_empty when position has no holders', () => {
    const lookup = buildLeaderLookupMaps([]);
    const resolved = resolveOrgLeaderEmployees({ options: { leaderPositionId: '9' } }, lookup);
    assert.equal(decideLeaderUserSync({ nextPositionId: '9', resolved }), 'skipped_empty');
  });

  it('skipped_ambiguous when multiple holders', () => {
    const lookup = buildLeaderLookupMaps([
      { id: 'e1', name: 'A', tenantUserId: 'u1', options: { position: '9' } },
      { id: 'e2', name: 'B', tenantUserId: 'u2', options: { position: '9' } }
    ]);
    const resolved = resolveOrgLeaderEmployees({ options: { leaderPositionId: '9' } }, lookup);
    assert.equal(decideLeaderUserSync({ nextPositionId: '9', resolved }), 'skipped_ambiguous');
  });

  it('does not sync when single holder has no tenantUserId', () => {
    const lookup = buildLeaderLookupMaps([{ id: 'e1', name: 'A', tenantUserId: null, options: { position: '9' } }]);
    const resolved = resolveOrgLeaderEmployees({ options: { leaderPositionId: '9' } }, lookup);
    assert.equal(decideLeaderUserSync({ nextPositionId: '9', resolved }), 'skipped_empty');
  });
});
