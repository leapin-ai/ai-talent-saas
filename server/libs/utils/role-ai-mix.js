/**
 * 与前端详情 RoleAiMixBar / buildRoleAiMix 同一套规则：
 * skill.aiExposure high→automated / medium→augmented / low→humanLed；
 * 缺省或非法值跳过（不计 medium，也不进占比分母）。
 * 列表、详情写回后的 skill、总览 workforceAiMix 均应走此逻辑。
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

/** 列表 aiMix：百分比 + 已评估条数作 total（与 AiMixCell / 详情 percent 一致） */
const deriveAiMixPercents = skills => {
  const counted = countRoleAiMix(skills);
  if (!counted.assessed) {
    return null;
  }
  const percent = count => Math.round((count / counted.assessed) * 1000) / 10;
  return {
    automated: percent(counted.automated),
    augmented: percent(counted.augmented),
    humanLed: percent(counted.humanLed),
    total: counted.assessed
  };
};

module.exports = {
  MIX_KEYS,
  classifyAiExposure,
  countRoleAiMix,
  deriveAiMixPercents
};
