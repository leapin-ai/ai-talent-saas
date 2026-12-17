import { roundMixPercent } from '../aiMixFormat';

/** forecast 的 value / investment 为 0–100，缺值不画点，不压成 1–5 */
const clampScore = n => {
  // Number(null) === 0，不能把缺值当成原点
  if (n == null || n === '') {
    return null;
  }
  const raw = Number(n);
  if (!Number.isFinite(raw)) {
    return null;
  }
  return Math.min(100, Math.max(0, raw));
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
 * 任务价值与投入：只认 forecast 的 value / investment（0–100）和 prediction_confidence。
 * 缺 value 或 investment 不绘图，不把分数压成 1–5，也不用 importance 近似。
 */
export const projectTaskValueEffort = skill => {
  const value = clampScore(skill.value);
  const effort = clampScore(skill.investment);
  if (value == null || effort == null) {
    return null;
  }
  const confidence = skill.confidence || 'medium';
  return {
    id: String(skill.id),
    title: skill.name || '',
    activity: skill.activityTitle || skill.activityGroup || '',
    value,
    effort,
    change: skill.change || 'stable',
    confidence,
    opacity: confidenceOpacity(confidence)
  };
};

export const pointsFromSkills = skills => (Array.isArray(skills) ? skills : []).map(projectTaskValueEffort).filter(Boolean);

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
