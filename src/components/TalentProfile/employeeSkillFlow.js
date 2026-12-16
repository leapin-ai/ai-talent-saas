/**
 * key_skill_gaps → EmployeeSkillFlowCard 的 flow + 缺口文案。
 * 对齐 leapin-ui-drafts EmployeeSkillFlowCard，数据来自 /person/report.key_skill_gaps。
 */

const NOT_IN_ROLE_ID = 'today:not-in-role';

const readinessFromGap = item => {
  const current = Number(item?.current);
  const required = Number(item?.required);
  if (Number.isFinite(current) && Number.isFinite(required) && required > 0) {
    if (current <= 0) {
      return 'not_yet';
    }
    if (required - current >= 2) {
      return 'emerging';
    }
    if (required > current) {
      return 'developing';
    }
    return 'ready';
  }
  const nowCount = Array.isArray(item?.skillNow) ? item.skillNow.length : 0;
  if (nowCount === 0) {
    return 'not_yet';
  }
  if (nowCount > 1) {
    return 'emerging';
  }
  return 'developing';
};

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
    const targets = (links.filter(l => l.fromId === t.id) || []).slice().sort((a, b) => {
      return (futIdx.get(a.toId) ?? 999) - (futIdx.get(b.toId) ?? 999);
    });
    orderedLinks.push(...targets);
  }

  return { today, future, links: orderedLinks };
};

/**
 * @param {Array} gaps keySkillGaps
 * @param {{ locale?: string, futureLimit?: number }} options
 * @returns {{ flow: { today: Array, future: Array, links: Array }, gapByFutureName: Map<string, string> } | null}
 */
export const buildEmployeeSkillFlow = (gaps, options = {}) => {
  const list = (Array.isArray(gaps) ? gaps : [])
    .filter(item => item && (item.skillFuture || item.name))
    .slice()
    .sort((a, b) => (a.rank || 0) - (b.rank || 0) || (b.score || 0) - (a.score || 0));
  if (!list.length) {
    return null;
  }

  const locale = options.locale === 'zh' || String(options.locale || '').startsWith('zh') ? 'zh' : 'en';
  const futureLimit = Math.max(1, options.futureLimit ?? 8);
  const notInRoleName = locale === 'zh' ? '当前岗位尚未具备' : 'Not in the role today';

  const todayById = new Map();
  const futureByName = new Map();
  const gapByFutureName = new Map();
  const linkSet = new Set();

  const ensureToday = (name, fixedId) => {
    const id = fixedId || `today:${name}`;
    if (!todayById.has(id)) {
      todayById.set(id, { id, name });
    }
    return id;
  };

  for (const item of list) {
    const futureName = String(item.skillFuture || item.name || '').trim();
    if (!futureName) {
      continue;
    }
    const skillNow = Array.isArray(item.skillNow) ? item.skillNow.map(s => String(s || '').trim()).filter(Boolean) : [];
    const kind = skillNow.length === 0 ? 'new' : 'evolves';
    const readiness = readinessFromGap(item);
    const description = String(item.description || '').trim();
    if (description && !gapByFutureName.has(futureName)) {
      gapByFutureName.set(futureName, description);
    }

    const fromIds = skillNow.length
      ? skillNow.map(name => ensureToday(name))
      : [ensureToday(notInRoleName, NOT_IN_ROLE_ID)];

    const existing = futureByName.get(futureName);
    if (!existing) {
      futureByName.set(futureName, {
        name: futureName,
        kind,
        category: item.category || '',
        readiness,
        coachingNote: description,
        growsFromIds: new Set(fromIds),
        score: (kind === 'new' ? 30 : 20) + (Number(item.score) || 0) + Math.max(0, 20 - (item.rank || 20))
      });
    } else {
      fromIds.forEach(id => existing.growsFromIds.add(id));
      if (!existing.coachingNote && description) {
        existing.coachingNote = description;
      }
      if (kind === 'new') {
        existing.kind = 'new';
      }
    }
    fromIds.forEach(fromId => linkSet.add(`${fromId}=>${futureName}`));
  }

  const futureRaw = [...futureByName.values()]
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, futureLimit)
    .map(row => {
      const growsFromIds = [...row.growsFromIds];
      const onlyPlaceholder = growsFromIds.length === 1 && growsFromIds[0] === NOT_IN_ROLE_ID;
      return {
        id: `future:${row.name}`,
        name: row.name,
        kind: onlyPlaceholder || row.kind === 'new' ? 'new' : 'evolves',
        category: row.category,
        readiness: row.readiness,
        coachingNote: row.coachingNote,
        growsFromIds: onlyPlaceholder ? growsFromIds : growsFromIds.filter(id => id !== NOT_IN_ROLE_ID)
      };
    });

  // new 且有真实今日技能时仍标 evolves（合并进未来）
  futureRaw.forEach(f => {
    const onlyPlaceholder = f.growsFromIds.length === 0 || (f.growsFromIds.length === 1 && f.growsFromIds[0] === NOT_IN_ROLE_ID);
    if (onlyPlaceholder) {
      f.kind = 'new';
      if (!f.growsFromIds.length) {
        f.growsFromIds = [NOT_IN_ROLE_ID];
      }
    } else {
      f.kind = 'evolves';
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
    links.push({ fromId, toId, kind: futureRaw.find(f => f.id === toId)?.kind || 'evolves' });
  }

  const usedToday = new Set(links.map(l => l.fromId));
  const todayRaw = [...todayById.values()].filter(t => usedToday.has(t.id));
  const layout = orderSkillFlowColumns(todayRaw, futureRaw, links, NOT_IN_ROLE_ID);

  return {
    flow: {
      today: layout.today,
      future: layout.future,
      links: layout.links
    },
    gapByFutureName
  };
};
