import { roundMixPercent } from '../aiMixFormat';

const clampLevel = n => {
  const raw = Number(n);
  if (!Number.isFinite(raw)) {
    return null;
  }
  return Math.min(5, Math.max(1, Math.round(raw)));
};

const confidenceOpacity = confidence => {
  if (confidence === 'low') {
    return 0.45;
  }
  if (confidence === 'medium') {
    return 0.72;
  }
  return 1;
};

/**
 * 任务价值与投入：优先 forecast 的 value / investment；
 * 旧数据缺字段时回落到 importanceYear + 变化幅度近似。
 */
const effortFromShift = (now, future, change) => {
  const shift = Math.abs(future - now);
  const buildCost = change === 'enhanced' || change === 'must_build' || change === 'ai_emerging' || change === 'new' ? 1 : 0;
  return Math.min(5, Math.max(1, Math.round(1 + shift * 2 + buildCost)));
};

export const projectTaskValueEffort = skill => {
  const change = skill.change || 'stable';
  const confidence = skill.confidence || 'medium';
  const fromForecastValue = clampLevel(skill.value);
  const fromForecastInvestment = clampLevel(skill.investment);
  const now = clampLevel(skill.importanceNow);
  const year = clampLevel(skill.importanceYear);
  const value = fromForecastValue ?? year ?? now ?? 1;
  const effort = fromForecastInvestment ?? effortFromShift(now ?? value, value, change);
  return {
    id: String(skill.id),
    title: skill.name || '',
    activity: skill.activityTitle || skill.activityGroup || '',
    value,
    effort,
    change,
    confidence,
    opacity: confidenceOpacity(confidence)
  };
};

export const pointsFromSkills = skills => (Array.isArray(skills) ? skills : []).map(projectTaskValueEffort);

/**
 * Map skill.aiExposure → automated / augmented / humanLed.
 * Missing exposure is skipped (not treated as medium).
 * 须与 server/libs/utils/role-ai-mix.js（列表 deriveAiMix / 总览 workforceAiMix）保持同一规则。
 */
export const buildRoleAiMix = skills => {
  const counts = { automated: 0, augmented: 0, humanLed: 0 };
  (skills || []).forEach(skill => {
    const level = skill.aiExposure;
    if (level === 'high') {
      counts.automated += 1;
    } else if (level === 'low') {
      counts.humanLed += 1;
    } else if (level === 'medium') {
      counts.augmented += 1;
    }
  });
  const total = counts.automated + counts.augmented + counts.humanLed;
  const percent = key => (total ? roundMixPercent((counts[key] / total) * 100) : 0);
  return {
    total,
    counts,
    percent: {
      automated: percent('automated'),
      augmented: percent('augmented'),
      humanLed: percent('humanLed')
    }
  };
};
