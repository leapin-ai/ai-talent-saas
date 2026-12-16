const toTime = value => {
  if (value == null || value === '') {
    return 0;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
};

const latestTimestamp = (...values) => values.reduce((max, value) => Math.max(max, toTime(value)), 0);

const isReadinessCompleted = item => item?.lastAssessment === 'assessed';

const compareIdDesc = (a, b) => {
  const left = a?.id == null || a.id === '' ? '0' : String(a.id);
  const right = b?.id == null || b.id === '' ? '0' : String(b.id);
  try {
    const diff = BigInt(right) - BigInt(left);
    if (diff > 0n) {
      return 1;
    }
    if (diff < 0n) {
      return -1;
    }
    return 0;
  } catch (error) {
    if (right === left) {
      return 0;
    }
    return right > left ? 1 : -1;
  }
};

const SORT_FIELDS = new Set(['readiness', 'profileCompletion', 'readinessUpdatedAt']);

/** 与列表 ReadinessBar 的展示条件一致；不展示时按空值，排序时放最后 */
const displayedReadiness = item => {
  const show = (item?.lastAssessment === 'assessed' || item?.lastAssessment === 'outdated') && item?.positionPublished !== false && item?.readiness != null && item?.readiness !== '';
  if (!show) {
    return null;
  }
  const num = Number(item.readiness);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.min(100, Math.max(0, num));
};

/** 与列表 CompletionRing 的展示条件一致 */
const displayedProfileCompletion = item => {
  if (item?.lastAssessment === 'never' || item?.lastAssessment === 'inProgress') {
    return null;
  }
  if (item?.profileCompletionPercent == null || item?.profileCompletionPercent === '') {
    return null;
  }
  const num = Number(item.profileCompletionPercent);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(num)));
};

const asSortList = sort => {
  if (Array.isArray(sort)) {
    return sort;
  }
  if (sort && typeof sort === 'object') {
    return [sort];
  }
  return [];
};

const resolvePeopleReadinessSort = sort => {
  const item = asSortList(sort).find(entry => entry && SORT_FIELDS.has(entry.name));
  if (!item) {
    return null;
  }
  return {
    field: item.name,
    direction: String(item.sort || '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC'
  };
};

/** 与列表「更新时间」一致：没有相关更新时间时按空值，两种方向都排到最后 */
const displayedUpdatedAt = item => {
  const fromSortAt = Number(item?.readinessSortAt);
  if (Number.isFinite(fromSortAt) && fromSortAt > 0) {
    return fromSortAt;
  }
  const fromDisplay = toTime(item?.readinessUpdatedAt);
  return fromDisplay > 0 ? fromDisplay : null;
};

const compareNullableNumber = (left, right, direction) => {
  const emptyLeft = left == null;
  const emptyRight = right == null;
  if (emptyLeft && emptyRight) {
    return 0;
  }
  if (emptyLeft) {
    return 1;
  }
  if (emptyRight) {
    return -1;
  }
  return direction === 'ASC' ? left - right : right - left;
};

/** 已完成就绪度在前，同组按更新时间倒序，再按 id 倒序 */
const comparePeopleReadinessList = (a, b) => {
  const doneDiff = Number(isReadinessCompleted(b)) - Number(isReadinessCompleted(a));
  if (doneDiff) {
    return doneDiff;
  }
  const timeDiff = (Number(b?.readinessSortAt) || 0) - (Number(a?.readinessSortAt) || 0);
  if (timeDiff) {
    return timeDiff;
  }
  return compareIdDesc(a, b);
};

const sortPeopleReadinessList = (rows, sort) => {
  const list = Array.isArray(rows) ? [...rows] : [];
  const resolved = resolvePeopleReadinessSort(sort);
  if (!resolved) {
    return list.sort(comparePeopleReadinessList);
  }
  const pick =
    resolved.field === 'profileCompletion' ? displayedProfileCompletion : resolved.field === 'readinessUpdatedAt' ? displayedUpdatedAt : displayedReadiness;
  return list.sort((a, b) => {
    const diff = compareNullableNumber(pick(a), pick(b), resolved.direction);
    if (diff) {
      return diff;
    }
    return compareIdDesc(a, b);
  });
};

module.exports = {
  latestTimestamp,
  comparePeopleReadinessList,
  displayedReadiness,
  displayedProfileCompletion,
  displayedUpdatedAt,
  resolvePeopleReadinessSort,
  sortPeopleReadinessList
};
