/**
 * 人机工作构成唯一计算口径（列表 / 详情 / 总览接口共用）：
 * skill.aiExposure high→automated / medium→augmented / low→humanLed；
 * 缺省或非法值跳过（不计 medium，也不进占比分母）。
 * 前端仅写回前预览（无接口）用 buildRoleAiMix 现算，规则须与此保持一致。
 */

const MIX_KEYS = ['automated', 'augmented', 'humanLed'];

const emptyCounts = () => ({ automated: 0, augmented: 0, humanLed: 0 });

const classifyAiExposure = level => {
  if (level === 'high') {
    return 'automated';
  }
  if (level === 'medium') {
    return 'augmented';
  }
  if (level === 'low') {
    return 'humanLed';
  }
  return null;
};

/** @returns {{ automated: number, augmented: number, humanLed: number, unassessed: number, total: number, assessed: number }} */
const countRoleAiMix = skills => {
  const counts = emptyCounts();
  let unassessed = 0;
  const list = Array.isArray(skills) ? skills : [];
  list.forEach(skill => {
    const key = classifyAiExposure(skill?.aiExposure);
    if (key) {
      counts[key] += 1;
    } else {
      unassessed += 1;
    }
  });
  const assessed = counts.automated + counts.augmented + counts.humanLed;
  return Object.assign({}, counts, {
    unassessed,
    assessed,
    total: list.length
  });
};

/**
 * 计数 → 对外统一的 aiMix：百分比（一位小数，分母仅已评估）+ 已评估条数作 total；无已评估返回 null。
 * 列表 / 详情 / 总览接口都返回这个结构，前端只展示不再自算。
 */
const toAiMix = counts => {
  const assessed = MIX_KEYS.reduce((sum, key) => sum + (counts?.[key] || 0), 0);
  if (!assessed) {
    return null;
  }
  const percent = key => Math.round(((counts[key] || 0) / assessed) * 1000) / 10;
  return {
    automated: percent('automated'),
    augmented: percent('augmented'),
    humanLed: percent('humanLed'),
    total: assessed
  };
};

const deriveAiMixPercents = skills => toAiMix(countRoleAiMix(skills));

module.exports = {
  MIX_KEYS,
  classifyAiExposure,
  countRoleAiMix,
  toAiMix,
  deriveAiMixPercents
};
