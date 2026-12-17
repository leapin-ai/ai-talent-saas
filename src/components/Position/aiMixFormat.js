/** 任务 AI 构成百分比展示：统一一位小数四舍五入（与 buildRoleAiMix / role-ai-mix 一致），勿再二次 Math.round 成整数。 */
export const roundMixPercent = value => {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.round(num * 10) / 10;
};

export const formatMixPercent = value => {
  const rounded = roundMixPercent(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};
