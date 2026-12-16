const SORT_FIELDS = new Set(['changeMagnitude', 'timeReleased', 'updatedAt']);

/** 已完成评估才有 AI 影响；未完成在升序和降序都排到最后 */
const CHANGE_MAGNITUDE_ORDER_SQL = `CASE
  WHEN assessment_status = 'completed' AND change_magnitude = 'high' THEN 3
  WHEN assessment_status = 'completed' AND change_magnitude = 'medium' THEN 2
  WHEN assessment_status = 'completed' AND change_magnitude = 'low' THEN 1
  ELSE NULL
END`;

/** 与列表 timeReleased 同口径：仅已完成，优先 outlook.aiEfficiencyGain，否则 verdict */
const TIME_RELEASED_ORDER_SQL = `CASE
  WHEN assessment_status = 'completed' THEN LEAST(100, GREATEST(0, ROUND((
    COALESCE(
      CASE
        WHEN COALESCE(outlook->>'aiEfficiencyGain', '') ~ '^-?[0-9]+(\\.[0-9]+)?%?$'
          THEN regexp_replace(outlook->>'aiEfficiencyGain', '%$', '')::numeric
        ELSE NULL
      END,
      CASE
        WHEN COALESCE(verdict->>'aiEfficiencyGain', '') ~ '^-?[0-9]+(\\.[0-9]+)?%?$'
          THEN regexp_replace(verdict->>'aiEfficiencyGain', '%$', '')::numeric
        ELSE NULL
      END
    )
  ))))
  ELSE NULL
END`;

const asSortList = sort => {
  if (Array.isArray(sort)) {
    return sort;
  }
  if (sort && typeof sort === 'object') {
    return [sort];
  }
  return [];
};

const resolvePositionListSort = sort => {
  const item = asSortList(sort).find(entry => entry && SORT_FIELDS.has(entry.name));
  if (!item) {
    return null;
  }
  return {
    field: item.name,
    direction: String(item.sort || '').toUpperCase() === 'ASC' ? 'ASC' : 'DESC'
  };
};

/**
 * @param {Array|Object|null} sort
 * @param {(sql: string) => unknown} [literal] 把表达式包成 Sequelize.literal；缺省则 order 里放 SQL 字符串
 */
const buildPositionListOrder = (sort, literal) => {
  const resolved = resolvePositionListSort(sort);
  const idTie = ['id', 'DESC'];
  if (!resolved) {
    return { kind: 'default' };
  }
  if (resolved.field === 'updatedAt') {
    return {
      kind: 'column',
      order: [['updatedAt', resolved.direction], idTie]
    };
  }
  const sql = resolved.field === 'changeMagnitude' ? CHANGE_MAGNITUDE_ORDER_SQL : TIME_RELEASED_ORDER_SQL;
  const expression = `(${sql}) ${resolved.direction} NULLS LAST`;
  return {
    kind: 'expression',
    field: resolved.field,
    direction: resolved.direction,
    expression,
    order: [typeof literal === 'function' ? literal(expression) : expression, idTie]
  };
};

module.exports = {
  SORT_FIELDS,
  CHANGE_MAGNITUDE_ORDER_SQL,
  TIME_RELEASED_ORDER_SQL,
  resolvePositionListSort,
  buildPositionListOrder
};
