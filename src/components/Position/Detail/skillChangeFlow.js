/**
 * role_report.skill_change（或 outlook.skillChange）→ RoleSkillFlowCard 的 flow 数据。
 * 对齐 leapin-ui-drafts RoleSkillFlowCard / readiness skill_change 边结构。
 */

const NOT_IN_ROLE_ID = 'today:not-in-role';

/** 二分图布局：按对侧邻接中位数排序，减少丝带交叉 */
const medianIndex = indices => {
  if (!indices.length) {
    return Number.POSITIVE_INFINITY;
  }
  const sorted = [...indices].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const orderSkillFlowColumns = (todayRaw, futureRaw, links, placeholderId) => {
  const targetsByToday = new Map();
  const sourcesByFuture = new Map();
  for (const link of links) {
    if (!targetsByToday.has(link.fromId)) {
      targetsByToday.set(link.fromId, []);
    }
    targetsByToday.get(link.fromId).push(link.toId);
    if (!sourcesByFuture.has(link.toId)) {
      sourcesByFuture.set(link.toId, []);
    }
    sourcesByFuture.get(link.toId).push(link.fromId);
  }

  let future = [...futureRaw];
  let today = [...todayRaw];

  for (let pass = 0; pass < 3; pass += 1) {
    const futIdx = new Map(future.map((f, i) => [f.id, i]));
    const placeholder = today.filter(t => t.id === placeholderId);
    const rest = today
      .filter(t => t.id !== placeholderId)
      .sort((a, b) => {
        const ma = medianIndex((targetsByToday.get(a.id) || []).map(id => futIdx.get(id)).filter(n => Number.isFinite(n)));
        const mb = medianIndex((targetsByToday.get(b.id) || []).map(id => futIdx.get(id)).filter(n => Number.isFinite(n)));
        return ma - mb || a.name.localeCompare(b.name);
      });
    today = [...placeholder, ...rest];

    const todayIdx = new Map(today.map((t, i) => [t.id, i]));
    future = [...future].sort((a, b) => {
      const ma = medianIndex((sourcesByFuture.get(a.id) || []).map(id => todayIdx.get(id)).filter(n => Number.isFinite(n)));
      const mb = medianIndex((sourcesByFuture.get(b.id) || []).map(id => todayIdx.get(id)).filter(n => Number.isFinite(n)));
      return ma - mb || a.name.localeCompare(b.name);
    });
  }

  const futIdx = new Map(future.map((f, i) => [f.id, i]));
  const orderedLinks = [];
  for (const t of today) {
    const targets = links
      .filter(l => l.fromId === t.id)
      .slice()
      .sort((a, b) => (futIdx.get(a.toId) ?? 999) - (futIdx.get(b.toId) ?? 999));
    orderedLinks.push(...targets);
  }

  return { today, future, links: orderedLinks };
};

const READINESS_RANK = { not_yet: 0, emerging: 1, developing: 2, ready: 3 };

/**
 * SkillReadiness：
 * - emerging 起步中：新技能
 * - not_yet 萌芽中：演进技能且团队尚不具备（无今日来源 / 无覆盖信号）
 * - developing 发展中：演进且团队部分具备
 * - ready 已就绪：演进且团队人人具备
 * 尚无团队覆盖率字段时，用 shift 近似 developing / ready。
 */
const readinessFromEdge = ({ kind, shift, hasRealToday }) => {
  const key = String(shift || '').toLowerCase();
  if (kind === 'new' || !hasRealToday || key === 'new') {
    return 'emerging';
  }
  if (key === 'persist') {
    return 'ready';
  }
  if (key === 'change' || key === 'merge' || key === 'replace') {
    return 'developing';
  }
  return 'not_yet';
};

const worseReadiness = (a, b) => {
  const ra = READINESS_RANK[a] ?? 1;
  const rb = READINESS_RANK[b] ?? 1;
  return ra <= rb ? a : b;
};

const normalizeSkillChange = input => {
  if (!Array.isArray(input)) {
    return [];
  }
  return input
    .map(item => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const edges = (Array.isArray(item.edges) ? item.edges : [])
        .map(edge => {
          if (!edge || typeof edge !== 'object') {
            return null;
          }
          const skillToday = edge.skillToday || edge.skill_today || null;
          const skillFuture = edge.skillFuture || edge.skill_future || null;
          return {
            shift: edge.shift || '',
            coachingNote: edge.coachingNote || edge.coaching_note || '',
            skillToday:
              skillToday && typeof skillToday === 'object'
                ? { name: String(skillToday.name || '').trim(), category: String(skillToday.category || '').trim() }
                : null,
            skillFuture:
              skillFuture && typeof skillFuture === 'object'
                ? { name: String(skillFuture.name || '').trim(), category: String(skillFuture.category || '').trim() }
                : null
          };
        })
        .filter(edge => edge && edge.skillFuture && edge.skillFuture.name);
      if (!edges.length) {
        return null;
      }
      return {
        taskId: String(item.taskId || item.task_id || ''),
        task: item.task || '',
        edges
      };
    })
    .filter(Boolean);
};

/**
 * @param {Array} skillChange role_report.skill_change 或 outlook.skillChange
 * @param {{ locale?: string, futureLimit?: number }} options
 * @returns {{ today: Array, future: Array, links: Array } | null}
 */
export const buildFlowFromSkillChange = (skillChange, options = {}) => {
  const rows = normalizeSkillChange(skillChange);
  if (!rows.length) {
    return null;
  }
  const locale = options.locale === 'zh' || String(options.locale || '').startsWith('zh') ? 'zh' : 'en';
  const futureLimit = Math.max(1, options.futureLimit ?? 7);
  const notInRoleName = locale === 'zh' ? '当前岗位尚未具备' : 'Not in the role today';

  const todayById = new Map();
  const futureByName = new Map();
  const linkSet = new Set();

  const ensureToday = (name, fixedId) => {
    const id = fixedId || `today:${name}`;
    if (!todayById.has(id)) {
      todayById.set(id, { id, name });
    }
    return id;
  };

  for (const row of rows) {
    const taskKey = row.taskId ? `${row.taskId}::${row.task}` : row.task || 'task';
    for (const edge of row.edges) {
      const futureName = edge.skillFuture.name;
      const todayName = edge.skillToday?.name;
      const fromId = todayName ? ensureToday(todayName) : ensureToday(notInRoleName, NOT_IN_ROLE_ID);
      const shift = String(edge.shift || '').toLowerCase();
      const hasRealToday = Boolean(todayName);
      const kind = !hasRealToday || shift === 'new' ? 'new' : 'evolves';
      const readiness = readinessFromEdge({ kind, shift, hasRealToday });
      const category = edge.skillFuture.category || edge.skillToday?.category || '';
      const existing = futureByName.get(futureName);
      if (!existing) {
        futureByName.set(futureName, {
          name: futureName,
          kind,
          category,
          readiness,
          coachingNote: edge.coachingNote || '',
          growsFromIds: new Set([fromId]),
          taskKeys: new Set([taskKey]),
          score: (kind === 'new' ? 30 : 20) + (shift === 'replace' || shift === 'merge' ? 5 : 0)
        });
      } else {
        existing.growsFromIds.add(fromId);
        existing.taskKeys.add(taskKey);
        existing.readiness = worseReadiness(existing.readiness, readiness);
        if (!existing.coachingNote && edge.coachingNote) {
          existing.coachingNote = edge.coachingNote;
        }
        if (kind === 'new') {
          existing.kind = 'new';
        }
        if (category && !existing.category) {
          existing.category = category;
        }
      }
      linkSet.add(`${fromId}=>${futureName}`);
    }
  }

  const futureRaw = [...futureByName.values()]
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, futureLimit)
    .map(row => {
      const hasReal = [...row.growsFromIds].some(id => id !== NOT_IN_ROLE_ID);
      const growsFromIds = hasReal ? [...row.growsFromIds].filter(id => id !== NOT_IN_ROLE_ID) : [...row.growsFromIds];
      const kind = hasReal ? (row.kind === 'new' && growsFromIds.every(id => id === NOT_IN_ROLE_ID) ? 'new' : 'evolves') : 'new';
      return {
        id: `future:${row.name}`,
        name: row.name,
        kind: hasReal ? 'evolves' : 'new',
        category: row.category,
        readiness: row.readiness,
        coachingNote: row.coachingNote,
        growsFromIds,
        taskKeys: [...row.taskKeys]
      };
    });

  // kind / readiness 收敛：仅占位 → 新技能 emerging；演进误标 emerging → not_yet
  futureRaw.forEach(f => {
    const onlyPlaceholder =
      !f.growsFromIds.length || (f.growsFromIds.length === 1 && f.growsFromIds[0] === NOT_IN_ROLE_ID);
    if (onlyPlaceholder) {
      f.kind = 'new';
      f.readiness = 'emerging';
      return;
    }
    f.kind = 'evolves';
    if (f.readiness === 'emerging') {
      f.readiness = 'not_yet';
    }
  });

  const futureIds = new Set(futureRaw.map(f => f.id));
  const futureNameToId = new Map(futureRaw.map(f => [f.name, f.id]));
  const allowedFrom = new Map(futureRaw.map(f => [f.id, new Set(f.growsFromIds)]));

  const links = [];
  for (const token of linkSet) {
    const [fromId, fname] = token.split('=>', 2);
    const toId = futureNameToId.get(fname);
    if (!toId || !futureIds.has(toId)) {
      continue;
    }
    if (!allowedFrom.get(toId)?.has(fromId)) {
      continue;
    }
    links.push({ fromId, toId });
  }

  const usedToday = new Set(links.map(l => l.fromId));
  const todayRaw = [...todayById.values()].filter(t => usedToday.has(t.id));
  const layout = orderSkillFlowColumns(todayRaw, futureRaw, links, NOT_IN_ROLE_ID);

  return {
    today: layout.today,
    future: layout.future,
    links: layout.links
  };
};

export { NOT_IN_ROLE_ID };
