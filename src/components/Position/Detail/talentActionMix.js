/** Action Mix 四桶：与 draft rolehub talent tab 对齐；move 对应 draft 的 stretch 桶 */

export const TALENT_ACTION_MIX_KEYS = ['upskill', 'reskill', 'move', 'assess_further'];

const asArray = value => (Array.isArray(value) ? value : []);

/** recommended_actions.cta_url：仅保留 http(s)，作为 href 新开页打开 */
export const normalizeCtaUrl = value => {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^https?:\/\//i.test(text) ? text : '';
};

/** 纯数字 / 超长 id 不当作展示名 */
export const looksLikePersonId = value => {
  const text = String(value || '').trim();
  if (!text) {
    return true;
  }
  if (/^\d{8,}$/.test(text)) {
    return true;
  }
  if (/^[0-9a-f-]{20,}$/i.test(text)) {
    return true;
  }
  return false;
};

export const displayPersonName = person => {
  const raw = String(person?.name || '').trim();
  if (raw && !looksLikePersonId(raw)) {
    return raw;
  }
  const fallback = String(person?.displayName || person?.label || '').trim();
  if (fallback && !looksLikePersonId(fallback)) {
    return fallback;
  }
  return raw || fallback || '—';
};

export const personInitials = name => {
  const text = String(name || '').trim();
  if (!text || text === '—' || looksLikePersonId(text)) {
    return '?';
  }
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    const token = parts[0];
    return /[A-Za-z]/.test(token[0]) ? token.slice(0, 2).toUpperCase() : token.slice(0, 1);
  }
  const a = parts[0][0] || '';
  const b = parts[parts.length - 1][0] || '';
  const initials = `${a}${b}`;
  return /[A-Za-z]/.test(initials) ? initials.toUpperCase() : initials.slice(0, 2);
};

/** 结果与行动缺口：对齐 draft band + 1–4 段条；无等级时用 score 近似 */
export const normalizeTalentGap = (gap, index = 0) => {
  if (!gap || typeof gap !== 'object') {
    return null;
  }
  const rank = Number(gap.rank);
  const title = gap.skill_future || gap.skillFuture || gap.name || gap.title || '';
  const name = String(title).slice(0, 200);
  if (!name) {
    return null;
  }
  let current = Number(gap.current ?? gap.currentLevel ?? gap.level_now ?? gap.levelNow);
  let required = Number(gap.required ?? gap.futureLevel ?? gap.level_future ?? gap.levelFuture);
  if (!Number.isFinite(current) || !Number.isFinite(required)) {
    const score = Number(gap.score);
    if (Number.isFinite(score) && score >= 70) {
      current = 1;
      required = 3;
    } else if (Number.isFinite(score) && score >= 40) {
      current = 2;
      required = 3;
    } else {
      // 无等级时按员工页「起步」口径：current=1 → emerging（金），勿落成 not_yet 橙
      current = 1;
      required = 3;
    }
  }
  current = Math.max(0, Math.min(4, Math.round(current)));
  required = Math.max(1, Math.min(4, Math.round(required)));
  const delta = required - current;
  const band = gap.band || (current <= 0 ? 'not_yet' : delta <= 0 ? 'ready' : delta >= 2 ? 'emerging' : 'developing');
  return {
    rank: Number.isFinite(rank) ? Math.round(rank) : index + 1,
    name,
    band,
    current,
    required
  };
};

const normalizeActionType = value => {
  const type = String(value || '')
    .trim()
    .toLowerCase();
  if (type === 'stretch') {
    return 'move';
  }
  if (type === 'upskill' || type === 'reskill' || type === 'move') {
    return type;
  }
  return null;
};

/** 取人对行动第一顺位（rank 最小；缺 rank 则列表首条） */
export const primaryRecommendedAction = actions => {
  const list = asArray(actions)
    .filter(item => item && typeof item === 'object')
    .slice()
    .sort((a, b) => {
      const ra = Number(a.rank);
      const rb = Number(b.rank);
      const aRank = Number.isFinite(ra) ? ra : Number.POSITIVE_INFINITY;
      const bRank = Number.isFinite(rb) ? rb : Number.POSITIVE_INFINITY;
      return aRank - bRank;
    });
  return list[0] || null;
};

/**
 * 按人对 recommended_actions 第一顺位分桶；无有效行动 → assess_further。
 * 不按 readiness 启发式重算（以报告原文为准）。
 */
export const assignTalentActionBucket = person => {
  const primary = person?.primaryAction || primaryRecommendedAction(person?.recommendedActions);
  const type = normalizeActionType(primary?.type);
  return type || 'assess_further';
};

export const buildTalentActionMixBuckets = people => {
  const groups = {
    upskill: [],
    reskill: [],
    move: [],
    assess_further: []
  };
  asArray(people).forEach(person => {
    groups[assignTalentActionBucket(person)].push(person);
  });
  return TALENT_ACTION_MIX_KEYS.map(key => ({
    key,
    count: groups[key].length,
    people: groups[key]
  }));
};

/** 对齐率：0–1 小数或 0–100 百分数 → 0–100；缺省 null（列表显示 —） */
const readinessPctOf = value => {
  if (value == null || value === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round(num <= 1 ? num * 100 : num)));
};

const profileCompletionOf = item => {
  if (!item || typeof item !== 'object') {
    return null;
  }
  const raw = item.profile_completion ?? item.profileCompletion ?? item.profileCompletionPercent ?? item.profileCompletionPct;
  if (raw == null || raw === '') {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? Math.min(100, Math.max(0, Math.round(num))) : null;
};

/** role_report input.params.people_actions → 人才行动列表行；directory 补姓名 / 摘要 / 对齐 / 档案 / 缺口 */
export const peopleFromRoleReportParams = (params, directory = []) => {
  const entryById = new Map();
  asArray(directory).forEach(item => {
    const id = String(item?.id || item?.personId || '');
    if (!id) {
      return;
    }
    const priorityGaps = asArray(item?.priorityGaps || item?.priority_gaps)
      .filter(gap => gap && typeof gap === 'object')
      .map((gap, gapIndex) => {
        const title = String(gap.title || gap.name || '').trim();
        if (!title) {
          return null;
        }
        const current = Number(gap.current ?? gap.current_level ?? gap.currentLevel);
        const required = Number(gap.required ?? gap.required_level ?? gap.requiredLevel);
        return {
          rank: Number.isFinite(Number(gap.rank)) ? Math.round(Number(gap.rank)) : gapIndex + 1,
          name: title.slice(0, 200),
          title: title.slice(0, 200),
          ...(Number.isFinite(current) ? { current: Math.max(0, Math.min(4, Math.round(current))) } : {}),
          ...(Number.isFinite(required) ? { required: Math.max(0, Math.min(4, Math.round(required))) } : {})
        };
      })
      .filter(Boolean);
    entryById.set(id, {
      name: String(item?.name || item?.personName || item?.label || '').trim(),
      summary: String(item?.summary || item?.where_they_stand || item?.whereTheyStand || '').trim(),
      readiness: readinessPctOf(item?.readiness ?? item?.readiness_score ?? item?.readinessScore),
      profileCompletion: profileCompletionOf(item),
      priorityGaps
    });
  });
  return asArray(params?.people_actions || params?.peopleActions).map((item, index) => {
    const recommendedActions = asArray(item.recommended_actions || item.recommendedActions)
      .filter(action => action && typeof action === 'object')
      .map((action, actionIndex) => {
        const rank = Number(action.rank);
        return {
          rank: Number.isFinite(rank) ? Math.round(rank) : actionIndex + 1,
          type: normalizeActionType(action.type) || String(action.type || '').toLowerCase() || 'upskill',
          title: action.title || action.name || '',
          summary: action.summary || action.description || action.detail || '',
          cta: action.cta || action.callToAction || action.call_to_action || '',
          ctaUrl: normalizeCtaUrl(action.cta_url ?? action.ctaUrl)
        };
      })
      .sort((a, b) => a.rank - b.rank);
    const primaryAction = primaryRecommendedAction(recommendedActions);
    const id = String(item.person_id || item.personId || item.id || index);
    const rawName = item.person_name || item.personName || item.name || '';
    const entry = entryById.get(id) || {};
    const resolved = entry.name || '';
    const name = !looksLikePersonId(rawName) ? rawName : resolved || rawName || id;
    const keySkillGaps = asArray(item.key_skill_gaps || item.keySkillGaps)
      .filter(gap => gap && typeof gap === 'object')
      .map((gap, gapIndex) => normalizeTalentGap(gap, gapIndex))
      .filter(gap => gap.name)
      .sort((a, b) => a.rank - b.rank);
    // 摘要 = 当前人 where_they_stand / summary；people_actions 缺省时用个人报告目录补
    const summary = String(item.summary || item.where_they_stand || item.whereTheyStand || entry.summary || '').trim();
    const priorityGaps = Array.isArray(entry.priorityGaps) && entry.priorityGaps.length ? entry.priorityGaps : [];
    const readiness = readinessPctOf(item.readiness ?? item.readiness_score ?? item.readinessScore) ?? entry.readiness ?? null;
    const profileCompletion = profileCompletionOf(item) ?? entry.profileCompletion ?? null;
    return {
      id,
      name,
      displayName: resolved || rawName,
      readiness,
      profileCompletion,
      summary,
      priorityGaps,
      keySkillGaps,
      recommendedActions,
      primaryAction
    };
  });
};

/** 岗位详情员工列表（enrichTalentRows.skillAnalysis）→ RoleTalentActions 行 */
export const peopleFromTalentEmployees = employees =>
  asArray(employees).map((emp, index) => {
    const analysis = emp?.skillAnalysis && typeof emp.skillAnalysis === 'object' ? emp.skillAnalysis : {};
    const plan = analysis.developmentPlan && typeof analysis.developmentPlan === 'object' ? analysis.developmentPlan : {};
    const recommendedActions = asArray(plan.recommendedActions || plan.recommended_actions)
      .filter(action => action && typeof action === 'object')
      .map((action, actionIndex) => {
        const rank = Number(action.rank);
        return {
          rank: Number.isFinite(rank) ? Math.round(rank) : actionIndex + 1,
          type: normalizeActionType(action.type) || String(action.type || '').toLowerCase() || 'upskill',
          title: action.title || action.name || '',
          summary: action.summary || action.description || action.detail || '',
          cta: action.cta || action.callToAction || action.call_to_action || '',
          ctaUrl: normalizeCtaUrl(action.ctaUrl ?? action.cta_url)
        };
      })
      .sort((a, b) => a.rank - b.rank);
    const primaryAction = primaryRecommendedAction(recommendedActions);
    const priorityGaps = asArray(analysis.priorityGaps || analysis.priority_gaps)
      .filter(gap => gap && typeof gap === 'object')
      .map((gap, gapIndex) => {
        const title = String(gap.title || gap.name || '').trim();
        if (!title) {
          return null;
        }
        const current = Number(gap.current ?? gap.current_level ?? gap.currentLevel);
        const required = Number(gap.required ?? gap.required_level ?? gap.requiredLevel);
        return {
          rank: Number.isFinite(Number(gap.rank)) ? Math.round(Number(gap.rank)) : gapIndex + 1,
          name: title.slice(0, 200),
          title: title.slice(0, 200),
          ...(Number.isFinite(current) ? { current: Math.max(0, Math.min(4, Math.round(current))) } : {}),
          ...(Number.isFinite(required) ? { required: Math.max(0, Math.min(4, Math.round(required))) } : {})
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.rank - b.rank);
    return {
      id: String(emp?.id || index),
      name: emp?.name || emp?.nameEn || '',
      displayName: emp?.name || emp?.nameEn || '',
      readiness: readinessPctOf(analysis.readiness ?? emp?.readiness),
      profileCompletion: profileCompletionOf(emp),
      summary: typeof analysis.summary === 'string' ? analysis.summary : '',
      priorityGaps,
      keySkillGaps: asArray(analysis.keySkillGaps || analysis.key_skill_gaps)
        .filter(gap => gap && typeof gap === 'object')
        .map((gap, gapIndex) => normalizeTalentGap(gap, gapIndex))
        .filter(gap => gap.name)
        .sort((a, b) => a.rank - b.rank),
      recommendedActions,
      primaryAction
    };
  });

/** RoleApply / 档案 personAnalyses → 同一结构（priorityGaps 与员工页最大技能缺口同源） */
export const peopleFromPersonAnalyses = personAnalyses =>
  asArray(personAnalyses).map((item, index) => {
    const analysis = item.analysis || {};
    const recommendedActions = asArray(analysis.recommendedActions || analysis.developmentPlan?.recommendedActions);
    const primaryAction = primaryRecommendedAction(recommendedActions);
    const readinessRaw = analysis.readiness;
    const readinessNum = readinessRaw == null || readinessRaw === '' ? null : Number(readinessRaw);
    const priorityGaps = asArray(analysis.priorityGaps || analysis.priority_gaps)
      .filter(gap => gap && typeof gap === 'object')
      .map((gap, gapIndex) => {
        const title = String(gap.title || gap.name || '').trim();
        if (!title) {
          return null;
        }
        const current = Number(gap.current ?? gap.current_level ?? gap.currentLevel);
        const required = Number(gap.required ?? gap.required_level ?? gap.requiredLevel);
        return {
          rank: Number.isFinite(Number(gap.rank)) ? Math.round(Number(gap.rank)) : gapIndex + 1,
          name: title.slice(0, 200),
          title: title.slice(0, 200),
          ...(Number.isFinite(current) ? { current: Math.max(0, Math.min(4, Math.round(current))) } : {}),
          ...(Number.isFinite(required) ? { required: Math.max(0, Math.min(4, Math.round(required))) } : {})
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.rank - b.rank);
    return {
      id: String(item.person?.id || item.person?.employeeId || index),
      name: item.person?.name || item.person?.employeeId || '',
      readiness: Number.isFinite(readinessNum) ? Math.min(100, Math.max(0, Math.round(readinessNum <= 1 ? readinessNum * 100 : readinessNum))) : null,
      profileCompletion: profileCompletionOf(item.person),
      summary: analysis.summary || '',
      priorityGaps,
      keySkillGaps: asArray(analysis.keySkillGaps || analysis.key_skill_gaps)
        .filter(gap => gap && typeof gap === 'object')
        .map((gap, gapIndex) => normalizeTalentGap(gap, gapIndex))
        .filter(gap => gap.name)
        .sort((a, b) => a.rank - b.rank),
      recommendedActions,
      primaryAction
    };
  });
