/**
 * 就绪度流程阶段产出 → 预览用 ProfileReadiness / RoleInsights 结构。
 * 与 server/libs/utils/readiness-report-map.js 对齐（Admin 预览不走租户会话，只能前端映射）。
 */

import { normalizeCtaUrl } from '@components/Position/Detail/talentActionMix';

const asArray = value => (Array.isArray(value) ? value : []);

export const unwrap = output => {
  if (!output || typeof output !== 'object') {
    return {};
  }
  if (output.result && typeof output.result === 'object' && !Array.isArray(output.result)) {
    return output.result;
  }
  return output;
};

const aiLevelToNum = value => {
  if (value == null || value === '') {
    return 0;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(5, Math.max(0, Math.round(value)));
  }
  const text = String(value).trim();
  if (!text || /^unknown$/i.test(text)) {
    return 0;
  }
  const matched = text.match(/A?\s*([1-5])/i);
  return matched ? Number(matched[1]) : 0;
};

/** person/assess level_confidence（0–1）→ low / medium / high */
const mapLevelConfidence = value => {
  if (value == null || value === '') {
    return null;
  }
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    if (key === 'high' || key === 'medium' || key === 'low') {
      return key;
    }
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return null;
  }
  if (n <= 0.45) {
    return 'low';
  }
  if (n < 0.8) {
    return 'medium';
  }
  return 'high';
};

const normalizeEvidence = list =>
  asArray(list)
    .map(item => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      const summary = typeof item.summary === 'string' ? item.summary.trim() : typeof item.description === 'string' ? item.description.trim() : '';
      const source = typeof item.source === 'string' ? item.source.trim() : '';
      if (!title && !summary && !source) {
        return null;
      }
      return { title, summary, source };
    })
    .filter(Boolean);

/** 个人评估证据 + 任务预测证据合并去重（先评估后预测，同 title/summary/source 只留一条） */
const mergeEvidence = (...lists) => {
  const seen = new Set();
  const merged = [];
  lists.forEach(list => {
    normalizeEvidence(list).forEach(item => {
      const key = `${item.title}\0${item.summary}\0${item.source}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      merged.push(item);
    });
  });
  return merged;
};

const mapGap = (item, index) => ({
  rank: item.rank ?? index + 1,
  title: item.title || item.name || '',
  description: item.description || item.detail || '',
  ...(item.current != null || item.current_level != null ? { current: aiLevelToNum(item.current ?? item.current_level) } : {}),
  ...(item.required != null || item.required_level != null ? { required: aiLevelToNum(item.required ?? item.required_level) } : {})
});

const toTextList = value =>
  (Array.isArray(value) ? value : [])
    .filter(item => typeof item === 'string')
    .map(item => item.trim())
    .filter(Boolean);

const firstText = (...candidates) => {
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
};

/** 与 server key-skill-gaps.normalizeKeySkillGaps 对齐；兼容 /person/report 的 snake_case */
const mapKeySkillGap = (item, index) => {
  if (!item || typeof item !== 'object') {
    return null;
  }
  const skillFuture = firstText(item.skillFuture, item.skill_future, item.name, item.title);
  const name = firstText(item.name, item.title, skillFuture);
  if (!name) {
    return null;
  }
  const rank = Number(item.rank);
  const score = item.score == null || item.score === '' ? NaN : Number(item.score);
  const category = typeof item.category === 'string' ? item.category.trim().toLowerCase() : '';
  return {
    rank: Number.isFinite(rank) ? Math.round(rank) : index + 1,
    category: ['tool', 'action', 'knowledge'].includes(category) ? category : '',
    name: name.slice(0, 200),
    skillNow: toTextList(item.skillNow ?? item.skill_now),
    skillFuture: (skillFuture || name).slice(0, 200),
    evolution: toTextList(item.evolution),
    score: Number.isFinite(score) ? score : null,
    primaryTask: firstText(item.primaryTask, item.primary_task),
    alsoOnTasks: toTextList(item.alsoOnTasks ?? item.also_on_tasks),
    description: firstText(item.description, item.detail, item.summary)
  };
};

const CHANGE_TO_SKILL = {
  stable: 'stable',
  increasing: 'enhanced',
  decreasing: 'declining',
  declining: 'declining',
  enhanced: 'enhanced',
  new: 'new',
  add: 'new',
  appear: 'new',
  disappear: 'declining',
  replaced: 'enhanced',
  replace: 'enhanced',
  change: 'enhanced',
  must_build: 'must_build',
  ai_emerging: 'ai_emerging'
};

const forecastChange = value => {
  const key = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  return CHANGE_TO_SKILL[key] || 'stable';
};

const STRATEGY_ACTIONS = ['BUILD', 'MOVE', 'BUY', 'AUGMENT'];

const normalizeStrategyAction = value => {
  const action = String(value || '')
    .trim()
    .toUpperCase();
  return STRATEGY_ACTIONS.includes(action) ? action : null;
};

/** person_reports + assess + forecast → ProfileReadiness.analysisOverride */
export const buildPersonAnalysis = ({ report, assess, forecast } = {}) => {
  const reportData = unwrap(report);
  const assessData = unwrap(assess);
  const forecastData = unwrap(forecast);
  const assessById = new Map(asArray(assessData.tasks).map(item => [String(item.task_id || item.task), item]));
  const skills = asArray(forecastData.tasks).map(task => {
    const assessTask = assessById.get(String(task.task_id)) || assessById.get(String(task.task)) || {};
    const current = aiLevelToNum(assessTask.ai_level);
    const required = aiLevelToNum(task.expected_ai_level);
    // 评估 unknown（current=0）仍按等级差标 gap/critical，避免预览指标与优先差距为空
    let status = 'onTarget';
    if (!current && !required) {
      status = 'unknown';
    } else if (required - current >= 2) {
      status = 'critical';
    } else if (required > current) {
      status = 'gap';
    } else if (current > required) {
      status = 'above';
    }
    return {
      id: task.task_id ? String(task.task_id) : undefined,
      name: task.task || assessTask.task || '',
      title: task.task || assessTask.task || '',
      current,
      required,
      status,
      confidence: mapLevelConfidence(assessTask.level_confidence) ?? mapLevelConfidence(task.prediction_confidence),
      // 问卷/评估证据与 forecast（任务预测）tasks[].evidence 叠加，避免有评估时丢掉预测证据
      evidence: mergeEvidence(assessTask.evidence, task.evidence)
    };
  });
  const reportMetrics = reportData.metrics && typeof reportData.metrics === 'object' ? reportData.metrics : {};
  const reportNumber = (fallback, ...candidates) => {
    for (const value of candidates) {
      if (value == null || value === '') {
        continue;
      }
      const n = Number(value);
      if (Number.isFinite(n)) {
        return Math.round(n);
      }
    }
    return fallback;
  };
  // 缺口 / 指标 / 行动计划均以报告原文为准，不再从 skills 反推
  const priorityGaps = asArray(reportData.priority_gaps || reportData.priorityGaps)
    .map(mapGap)
    .filter(item => item.title);
  const keySkillGaps = asArray(reportData.key_skill_gaps || reportData.keySkillGaps)
    .map(mapKeySkillGap)
    .filter(Boolean);
  const recommendedActions = asArray(reportData.recommended_actions || reportData.recommendedActions)
    .map((item, index) => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const title = firstText(item.title, item.name);
      if (!title) {
        return null;
      }
      const rank = Number(item.rank);
      return {
        rank: Number.isFinite(rank) ? Math.round(rank) : index + 1,
        type: String(item.type || '').trim().toLowerCase(),
        title: title.slice(0, 200),
        summary: firstText(item.summary, item.description, item.detail).slice(0, 1000),
        cta: firstText(item.cta, item.action).slice(0, 200),
        ctaUrl: normalizeCtaUrl(item.cta_url ?? item.ctaUrl)
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank);
  const readiness = reportData.readiness_score ?? reportData.readiness;
  return {
    readiness: readiness == null || !Number.isFinite(Number(readiness)) ? 0 : Math.min(100, Math.max(0, Math.round(Number(readiness)))),
    summary: reportData.where_they_stand || reportData.summary || '',
    metrics: {
      monthsToClose: reportNumber(null, reportData.months_to_close, reportData.monthsToClose, reportMetrics.months_to_close, reportMetrics.monthsToClose),
      criticalGaps: reportNumber(0, reportData.critical_gaps, reportData.criticalGaps, reportMetrics.critical_gaps, reportMetrics.criticalGaps),
      atOrAbove: reportNumber(0, reportData.at_or_above, reportData.atOrAbove, reportMetrics.at_or_above, reportMetrics.atOrAbove)
    },
    priorityGaps,
    keySkillGaps,
    recommendedActions,
    developmentPlan: recommendedActions.length ? { subtitle: '', recommendedActions, horizons: [] } : null,
    skills
  };
};

const AI_EXPOSURE_LEVELS = ['high', 'medium', 'low'];
const resolveAiExposure = (...candidates) => {
  for (const value of candidates) {
    const key = typeof value === 'string' ? value.trim().toLowerCase() : value;
    if (AI_EXPOSURE_LEVELS.includes(key)) {
      return key;
    }
  }
  // 缺省不要回落 medium：否则 RoleAiMixBar 会把无暴露度任务全算成「AI 增强 100%」
  return null;
};

/** forecast task.value / task.investment 是 0–100，原样用作坐标，不压成 1–5 */
const clampTaskAxis = value => {
  if (value == null || value === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.min(100, Math.max(0, num));
};

const normalizeImpactScore = value => {
  if (value == null || value === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round(num * 10) / 10));
};

const buildRoleSkills = forecast =>
  asArray(unwrap(forecast).tasks).map(task => ({
    id: String(task.task_id || task.task),
    name: task.task || '',
    activityGroup: task.activity || '',
    activityTitle: task.activity || '',
    origin: /new|add|appear/i.test(String(task.change || '')) ? 'new' : 'existing',
    importanceNow: task.importance_now,
    importanceYear: task.importance_year,
    value: clampTaskAxis(task.value),
    investment: clampTaskAxis(task.investment),
    change: forecastChange(task.change),
    confidence: mapLevelConfidence(task.prediction_confidence) || 'medium',
    aiExposure: resolveAiExposure(task.ai_exposure, task.aiExposure),
    contentItems: normalizeEvidence(task.evidence).map(item => ({
      title: item.title,
      description: item.summary,
      source: item.source
    }))
  }));

const buildRoleVerdict = report => {
  const data = unwrap(report);
  return {
    summary: data.headline || data.summary || '',
    today: data.what_drives_success_now || data.today || '',
    future: data.how_the_role_is_changing || data.future || '',
    futureLabel: '',
    aiEfficiencyGain: data.ai_efficiency_gain ?? data.aiEfficiencyGain ?? null,
    impactScore: normalizeImpactScore(data.impact_score ?? data.impactScore)
  };
};

const normalizeStrategyScore = value => {
  if (value == null || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

const buildRoleStrategies = report =>
  asArray(unwrap(report).workforce_strategy || unwrap(report).workforceStrategy)
    .map((item, index) => {
      const action = normalizeStrategyAction(item.action || item.type);
      if (!action) {
        return null;
      }
      return {
        id: item.id || `strategy-${index}`,
        action,
        title: item.title || item.name || action,
        detail: item.detail || item.description || item.summary || '',
        score: normalizeStrategyScore(item.score ?? item.priority ?? item.weight)
      };
    })
    .filter(Boolean);

const ACTION_MIX_TYPES = ['upskill', 'reskill', 'move'];

/** role_report.action_mix → 岗级第一顺位三维统计 */
export const buildRoleActionMix = report =>
  asArray(unwrap(report).action_mix || unwrap(report).actionMix)
    .map((item, index) => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const type = String(item.type || item.action || '')
        .trim()
        .toLowerCase();
      if (!ACTION_MIX_TYPES.includes(type)) {
        return null;
      }
      const primaryCount = Number(item.primary_count ?? item.primaryCount);
      const traitsRaw = item.common_traits ?? item.commonTraits;
      let commonTraits = '';
      if (typeof traitsRaw === 'string') {
        commonTraits = traitsRaw.trim();
      } else if (Array.isArray(traitsRaw)) {
        commonTraits = traitsRaw
          .map(part => (typeof part === 'string' ? part.trim() : ''))
          .filter(Boolean)
          .join('。');
      }
      return {
        id: item.id || `action-mix-${type}-${index}`,
        type,
        primaryCount: Number.isFinite(primaryCount) ? Math.max(0, Math.round(primaryCount)) : 0,
        score: normalizeStrategyScore(item.score),
        commonTraits
      };
    })
    .filter(Boolean);

/** role_report.skill_change → Skills change 流图快照 */
export const buildSkillChange = report => {
  const data = unwrap(report);
  return asArray(data.skill_change || data.skillChange)
    .map(item => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const edges = asArray(item.edges)
        .map(edge => {
          if (!edge || typeof edge !== 'object') {
            return null;
          }
          const skillToday = edge.skill_today || edge.skillToday;
          const skillFuture = edge.skill_future || edge.skillFuture;
          return {
            shift: edge.shift || '',
            coachingNote: edge.coaching_note || edge.coachingNote || '',
            skillToday: skillToday && typeof skillToday === 'object' ? { name: skillToday.name || '', category: skillToday.category || '' } : null,
            skillFuture: skillFuture && typeof skillFuture === 'object' ? { name: skillFuture.name || '', category: skillFuture.category || '' } : null
          };
        })
        .filter(Boolean);
      if (!edges.length) {
        return null;
      }
      return {
        taskId: String(item.task_id || item.taskId || ''),
        task: item.task || '',
        expectedAiLevel: item.expected_ai_level || item.expectedAiLevel || '',
        edges
      };
    })
    .filter(Boolean);
};

/** role_report + forecast → RoleInsightsContent / TalentActions */
export const buildRolePreview = ({ report, forecast } = {}) => ({
  skills: buildRoleSkills(forecast),
  verdict: buildRoleVerdict(report),
  strategies: buildRoleStrategies(report),
  skillChange: buildSkillChange(report),
  actionMix: buildRoleActionMix(report)
});
