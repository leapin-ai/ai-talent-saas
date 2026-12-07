/** 岗位洞察：任务 → SkillList 行 / outlook → 研判文案（详情页与写回预览共用） */

const TAG_TO_CHANGE = {
  critical_to_build: 'must_build',
  ai_emerging: 'ai_emerging',
  new: 'new',
  increasing: 'enhanced',
  stable: 'stable',
  decreasing: 'declining'
};

const LEVELS = ['high', 'medium', 'low'];

export const resolveAiExposure = (...candidates) => {
  for (const value of candidates) {
    const key = typeof value === 'string' ? value.trim().toLowerCase() : value;
    if (LEVELS.includes(key)) {
      return key;
    }
  }
  // 缺省不要回落 medium：否则 RoleAiMixBar 会把无暴露度任务全算成「AI 增强 100%」
  return null;
};

export const taskToSkill = (task, skillByTitle = null) => {
  const detail = task?.detail && typeof task.detail === 'object' ? task.detail : {};
  const fromItems = Array.isArray(detail.contentItems) ? detail.contentItems : Array.isArray(detail.evidence) ? detail.evidence : Array.isArray(detail.evidenceItems) ? detail.evidenceItems : null;

  let contentItems = [];
  if (fromItems) {
    contentItems = fromItems
      .map(item => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const title = typeof item.title === 'string' ? item.title.trim() : typeof item.sourceType === 'string' ? item.sourceType.trim() : '';
        const description = typeof item.description === 'string' ? item.description.trim() : typeof item.summary === 'string' ? item.summary.trim() : typeof item.desc === 'string' ? item.desc.trim() : '';
        const source = typeof item.source === 'string' ? item.source.trim() : typeof item.sourceReference === 'string' ? item.sourceReference.trim() : typeof item.reference === 'string' ? item.reference.trim() : '';
        if (!title && !description && !source) {
          return null;
        }
        return { title, description, source };
      })
      .filter(Boolean);
  }

  const activityGroup = task.activityGroup || '';
  const activityMatch = String(activityGroup).match(/^([A-Za-z]?\d{1,3})\s*[·.\-–—:]?\s*(.*)$/);
  const title = task.title || '';
  const matchedSkill = skillByTitle?.get(String(title).trim()) || null;
  return {
    id: String(task.id),
    name: title,
    activityGroup,
    activityCode: activityMatch?.[1] ? activityMatch[1].toUpperCase() : '',
    activityTitle: activityMatch?.[2] ? activityMatch[2].trim() : activityGroup,
    origin: task.changeTag === 'new' || task.changeTag === 'ai_emerging' ? 'new' : 'existing',
    importanceNow: task.importanceNow,
    importanceYear: task.importanceFuture,
    value: detail.value ?? task.value ?? matchedSkill?.value ?? null,
    investment: detail.investment ?? task.investment ?? matchedSkill?.investment ?? null,
    change: TAG_TO_CHANGE[task.changeTag] || 'stable',
    confidence: task.confidence || 'medium',
    // 与列表 deriveAiMix(position.skill) 对齐：优先 task.detail，缺省回落到 position.skill
    aiExposure: resolveAiExposure(detail.aiExposure, task.aiExposure, matchedSkill?.aiExposure),
    contentItems
  };
};

export const outlookToVerdict = outlook => {
  const data = outlook && typeof outlook === 'object' ? outlook : {};
  const today = Array.isArray(data.drivesSuccessNow) ? data.drivesSuccessNow.filter(Boolean).join('\n') : data.today || '';
  const future = Array.isArray(data.howRoleChanging) ? data.howRoleChanging.filter(Boolean).join('\n') : data.future || '';
  return {
    summary: data.summary || '',
    today,
    future,
    aiEfficiencyGain: data.aiEfficiencyGain ?? null,
    impactScore: data.impactScore ?? data.impact_score ?? null
  };
};

/** 与 RoleInsights 相同：tasks + position.skill 标题回填 → SkillList / RoleAiMixBar */
export const skillsFromPositionTasks = (tasks, positionSkill) => {
  if (!Array.isArray(tasks) || !tasks.length) {
    return [];
  }
  const skillByTitle = new Map();
  (Array.isArray(positionSkill) ? positionSkill : []).forEach(item => {
    const name = typeof item?.name === 'string' ? item.name.trim() : typeof item?.title === 'string' ? item.title.trim() : '';
    if (name && !skillByTitle.has(name)) {
      skillByTitle.set(name, item);
    }
  });
  return tasks.map(task => taskToSkill(task, skillByTitle));
};
