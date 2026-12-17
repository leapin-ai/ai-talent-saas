const KEY_SKILL_CATEGORIES = ['tool', 'action', 'knowledge'];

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

/** 兼容 camelCase（本地洞察）与 snake_case（/person/report.key_skill_gaps） */
const normalizeKeySkillGaps = gaps => {
  if (!Array.isArray(gaps)) {
    return [];
  }
  return gaps
    .map((item, index) => {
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
        category: KEY_SKILL_CATEGORIES.includes(category) ? category : '',
        name: name.slice(0, 200),
        skillNow: toTextList(item.skillNow ?? item.skill_now),
        skillFuture: (skillFuture || name).slice(0, 200),
        evolution: toTextList(item.evolution),
        score: Number.isFinite(score) ? score : null,
        primaryTask: firstText(item.primaryTask, item.primary_task),
        alsoOnTasks: toTextList(item.alsoOnTasks ?? item.also_on_tasks),
        description: firstText(item.description, item.detail, item.summary)
      };
    })
    .filter(Boolean);
};

const keySkillGapsSchemaHint = [
  {
    rank: 'number',
    category: 'tool|action|knowledge',
    name: 'string (same as skillFuture)',
    skillNow: ['string — current skill(s) evolving into skillFuture; [] when brand new'],
    skillFuture: 'string — skill required after AI reshapes the role',
    evolution: ['string, e.g. "<skillNow> → <skillFuture>" or "（新增）→ <skillFuture>"'],
    score: 'number (priority, higher = more critical)',
    primaryTask: 'string — position task (from position.skill) this skill mainly serves',
    alsoOnTasks: ['string — other related task names']
  }
];

module.exports = {
  KEY_SKILL_CATEGORIES,
  normalizeKeySkillGaps,
  keySkillGapsSchemaHint
};
