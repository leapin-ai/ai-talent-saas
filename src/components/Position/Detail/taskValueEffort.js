import { roundMixPercent } from '../aiMixFormat';

const clampLevel = n => {
  const raw = Number(n);
  if (!Number.isFinite(raw)) {
    return 1;
  }
  return Math.min(5, Math.max(1, Math.round(raw)));
};

const confidenceOpacity = confidence => {
  if (confidence === 'low') {
    return 0.55;
  }
  if (confidence === 'medium') {
    return 0.75;
  }
  return 1;
};

/**
 * Effort proxy until richer task_skills fields land:
 * each level of importance shift costs 2; enhance / emerging / must_build add 1.
 */
const effortFromShift = (now, future, change) => {
  const shift = Math.abs(future - now);
  const buildCost = change === 'enhanced' || change === 'must_build' || change === 'ai_emerging' || change === 'new' ? 1 : 0;
  return clampLevel(1 + shift * 2 + buildCost);
};

export const projectTaskValueEffort = skill => {
  const now = clampLevel(skill.importanceNow);
  const hasFuture = skill.importanceYear != null && Number.isFinite(Number(skill.importanceYear));
  const value = hasFuture ? clampLevel(skill.importanceYear) : now;
  const change = skill.change || 'stable';
  const confidence = skill.confidence || 'high';
  return {
    id: String(skill.id),
    title: skill.name || '',
    activity: skill.activityTitle || skill.activityGroup || '',
    value,
    effort: effortFromShift(skill.importanceNow == null ? value : now, value, change),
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
