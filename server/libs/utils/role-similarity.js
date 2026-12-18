/**
 * 岗位相似度（POST /role/similarity）组包与结果摘要纯函数。
 * 文档：ai-talent-readiness API_INTEGRATION_ROLE_SIMILARITY.md
 */

const TARGETS_PER_REQUEST = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isUuid = value => UUID_RE.test(String(value || ''));

const clampImportance = value => {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return 1;
  }
  return Math.min(5, Math.max(1, Math.round(n)));
};

/** positionTask 行 → API task 行 */
const mapTaskRow = row => {
  if (!row) {
    return null;
  }
  const taskId = row.id != null ? String(row.id) : row.task_id != null ? String(row.task_id) : '';
  const task = String(row.title || row.task || '').trim();
  if (!taskId || !task) {
    return null;
  }
  const mapped = {
    task_id: taskId,
    task,
    importance_now: clampImportance(row.importanceNow ?? row.importance_now)
  };
  const activity = row.activityGroup || row.activity_id || row.activity;
  if (activity) {
    mapped.activity_id = String(activity);
  }
  return mapped;
};

const mapTasks = rows => (Array.isArray(rows) ? rows : []).map(mapTaskRow).filter(Boolean);

const resolveIdMode = (...taskLists) => {
  const all = taskLists.flat();
  if (!all.length) {
    return 'default';
  }
  return all.every(item => isUuid(item.task_id)) ? 'rolehub' : 'default';
};

const chunk = (list, size = TARGETS_PER_REQUEST) => {
  const items = Array.isArray(list) ? list : [];
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
};

/** 无向边两端：按数值（snowflake）比较，与 SQL LEAST/GREATEST 一致 */
const comparePositionIds = (a, b) => {
  const left = String(a ?? '');
  const right = String(b ?? '');
  try {
    const ba = BigInt(left);
    const bb = BigInt(right);
    if (ba < bb) {
      return -1;
    }
    if (ba > bb) {
      return 1;
    }
    return 0;
  } catch {
    if (left < right) {
      return -1;
    }
    if (left > right) {
      return 1;
    }
    return 0;
  }
};

/**
 * 规范无向对：positionIdLow < positionIdHigh。
 * flipped=true 表示入参 (a,b) 与 (low,high) 方向相反，落库/展示时需翻转 task_pairs。
 */
const canonicalizePair = (a, b) => {
  const left = String(a);
  const right = String(b);
  if (comparePositionIds(left, right) <= 0) {
    return { positionIdLow: left, positionIdHigh: right, flipped: false };
  }
  return { positionIdLow: right, positionIdHigh: left, flipped: true };
};

const swapPairKeys = (pair, srcSnake, tgtSnake, srcCamel, tgtCamel) => {
  const next = { ...pair };
  const hasSrcSnake = Object.prototype.hasOwnProperty.call(pair, srcSnake);
  const hasTgtSnake = Object.prototype.hasOwnProperty.call(pair, tgtSnake);
  const hasSrcCamel = Object.prototype.hasOwnProperty.call(pair, srcCamel);
  const hasTgtCamel = Object.prototype.hasOwnProperty.call(pair, tgtCamel);
  const srcVal = hasSrcSnake ? pair[srcSnake] : hasSrcCamel ? pair[srcCamel] : undefined;
  const tgtVal = hasTgtSnake ? pair[tgtSnake] : hasTgtCamel ? pair[tgtCamel] : undefined;
  if (hasSrcSnake || hasSrcCamel || hasTgtSnake || hasTgtCamel) {
    next[srcSnake] = tgtVal;
    next[tgtSnake] = srcVal;
  }
  delete next[srcCamel];
  delete next[tgtCamel];
  return next;
};

/** 翻转任务对 source↔target（规范化为 snake_case） */
const flipTaskPairs = pairs =>
  (Array.isArray(pairs) ? pairs : []).map(pair => {
    if (!pair || typeof pair !== 'object') {
      return pair;
    }
    let next = { ...pair };
    next = swapPairKeys(next, 'source_task_id', 'target_task_id', 'sourceTaskId', 'targetTaskId');
    next = swapPairKeys(next, 'source_task', 'target_task', 'sourceTask', 'targetTask');
    next = swapPairKeys(next, 'source_activity_id', 'target_activity_id', 'sourceActivityId', 'targetActivityId');
    return next;
  });

const buildRoleBody = ({ roleId, role_id: roleIdAlt, roleName, role_name: roleNameAlt, tasks }) => ({
  role_id: String(roleId != null ? roleId : roleIdAlt),
  role_name: String(roleName || roleNameAlt || ''),
  tasks: mapTasks(tasks)
});

/**
 * 组装主请求：source=当前岗，targets=已发布其它岗（首批 ≤50）。
 * 无向落库后不再需要 reverseSources。
 * @returns {{ skip: true, output } | { skip: false, params, remainingTargets }}
 */
const buildPrimaryRequest = ({ language, source, targets }) => {
  const sourceBody = buildRoleBody(source);
  if (!sourceBody.tasks.length) {
    return {
      skip: true,
      output: {
        language,
        source_role_id: sourceBody.role_id,
        edges: [],
        skipped: true,
        skipReason: 'source_has_no_tasks'
      }
    };
  }
  const targetBodies = (Array.isArray(targets) ? targets : [])
    .map(item => buildRoleBody(item))
    .filter(item => item.tasks.length > 0 && item.role_id !== sourceBody.role_id);
  if (!targetBodies.length) {
    return {
      skip: true,
      output: {
        language,
        source_role_id: sourceBody.role_id,
        edges: [],
        skipped: true,
        skipReason: 'no_published_targets'
      }
    };
  }
  const batches = chunk(targetBodies, TARGETS_PER_REQUEST);
  const primaryTargets = batches[0];
  const remainingTargets = batches.slice(1).flat();
  const idMode = resolveIdMode(sourceBody.tasks, ...primaryTargets.map(item => item.tasks));
  return {
    skip: false,
    params: {
      language,
      source: sourceBody,
      targets: primaryTargets,
      id_mode: idMode
    },
    remainingTargets
  };
};

/** 反向 / 余批：source × targets（targets 通常为 [current]） */
const buildFollowupParams = ({ language, source, targets }) => {
  const sourceBody = buildRoleBody(source);
  const targetBodies = (Array.isArray(targets) ? targets : []).map(item => buildRoleBody(item)).filter(item => item.tasks.length > 0);
  if (!sourceBody.tasks.length || !targetBodies.length) {
    return null;
  }
  return {
    language,
    source: sourceBody,
    targets: targetBodies,
    id_mode: resolveIdMode(sourceBody.tasks, ...targetBodies.map(item => item.tasks))
  };
};

/** 上游 result → 落库行 + StageResult 摘要 */
const summarizeEdges = result => {
  const edges = Array.isArray(result?.edges) ? result.edges : [];
  const sourceRoleId = result?.source_role_id != null ? String(result.source_role_id) : null;
  return {
    language: result?.language || null,
    sourceRoleId,
    edges: edges.map(edge => ({
      targetRoleId: edge?.target_role_id != null ? String(edge.target_role_id) : null,
      overlapRate: Number.isFinite(Number(edge?.overlap_rate)) ? Math.round(Number(edge.overlap_rate)) : null,
      orgMoveAction: edge?.org_move_action != null ? String(edge.org_move_action) : null,
      suggestedOrgMove: edge?.suggested_org_move && typeof edge.suggested_org_move === 'object' ? edge.suggested_org_move : null,
      taskPairs: Array.isArray(edge?.task_pairs) ? edge.task_pairs : [],
      targetRoleName: edge?.target_role_name != null ? String(edge.target_role_name) : null
    }))
  };
};

const stageOutputFromResult = (result, extras = {}) => {
  const summary = summarizeEdges(result);
  return {
    language: summary.language,
    source_role_id: summary.sourceRoleId,
    source_role_name: extras.sourceRoleName || result?.source_role_name || null,
    edges: summary.edges.map(edge => ({
      target_role_id: edge.targetRoleId,
      target_role_name: edge.targetRoleName || extras.targetNames?.[edge.targetRoleId] || null,
      overlap_rate: edge.overlapRate,
      org_move_action: edge.orgMoveAction,
      suggested_org_move: edge.suggestedOrgMove,
      // Role map 右栏任务对表需要；落库另有完整 taskPairs
      task_pairs: edge.taskPairs
    })),
    edgeCount: summary.edges.length,
    ...extras.meta
  };
};

module.exports = {
  TARGETS_PER_REQUEST,
  isUuid,
  mapTaskRow,
  mapTasks,
  resolveIdMode,
  chunk,
  comparePositionIds,
  canonicalizePair,
  flipTaskPairs,
  buildRoleBody,
  buildPrimaryRequest,
  buildFollowupParams,
  summarizeEdges,
  stageOutputFromResult
};
