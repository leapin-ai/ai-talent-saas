const CHANGE_TAGS = ['critical_to_build', 'ai_emerging', 'new', 'increasing', 'stable', 'decreasing'];
const ACTIONS = ['BUILD', 'MOVE', 'BUY', 'AUGMENT'];
const READINESS_STATUS = ['critical', 'gap', 'onTarget', 'above', 'unknown'];

const SKILL_CHANGE_TO_TAG = {
  must_build: 'critical_to_build',
  ai_emerging: 'ai_emerging',
  new: 'new',
  enhanced: 'increasing',
  stable: 'stable',
  declining: 'decreasing'
};

const clampInt = (value, min, max, fallback) => {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(num)));
};

const mapSkillChange = change => SKILL_CHANGE_TO_TAG[change] || 'stable';

const normalizeAiEfficiencyGain = value => {
  if (value == null || value === '') {
    return null;
  }
  const num = Number(String(value).trim().replace(/%$/, ''));
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(num)));
};

module.exports = {
  CHANGE_TAGS,
  ACTIONS,
  READINESS_STATUS,
  SKILL_CHANGE_TO_TAG,
  clampInt,
  mapSkillChange,
  normalizeAiEfficiencyGain
};
