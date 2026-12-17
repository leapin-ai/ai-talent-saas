'use strict';

/**
 * ensureEmployeeForTenantUser 状态机（纯函数，便于单测）。
 * 实际写库仍在 employee 服务；此处只决定 outcome status。
 */
const resolveEnsureOutcome = ({
  invalidUser = false,
  closedUser = false,
  noContact = false,
  alreadyLinked = false,
  matchCount = 0,
  createIfMissing = true
} = {}) => {
  if (invalidUser) {
    return 'skipped_invalid_user';
  }
  if (closedUser) {
    return 'skipped_closed_user';
  }
  if (noContact) {
    return 'skipped_no_contact';
  }
  if (alreadyLinked) {
    return 'already_linked';
  }
  if (matchCount === 1) {
    return 'linked';
  }
  if (matchCount > 1) {
    return 'conflict';
  }
  if (!createIfMissing) {
    return 'unmatched';
  }
  return 'created';
};

/** 汇总 reconcile / 批量结果文案用计数 */
const summarizeEnsureResults = (results = []) => {
  const counts = {
    created: 0,
    linked: 0,
    already_linked: 0,
    skipped_no_contact: 0,
    skipped_closed_user: 0,
    conflict: 0,
    unmatched: 0,
    error: 0,
    other: 0
  };
  results.forEach(item => {
    const key = item && item.status;
    if (key && Object.prototype.hasOwnProperty.call(counts, key)) {
      counts[key] += 1;
    } else {
      counts.other += 1;
    }
  });
  return counts;
};

module.exports = {
  resolveEnsureOutcome,
  summarizeEnsureResults
};
