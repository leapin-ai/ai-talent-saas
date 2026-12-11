const {
  CHANGE_TAGS,
  ACTIONS,
  clampInt,
  mapSkillChange,
  normalizeAiEfficiencyGain
} = require('./constants');

/** 岗位任务写回、策略、优先行动、分析完成态 */
module.exports = ({ models, services, Op, fastify }) => {
  const markInterviewsInProgress = async ({ tenantId, positionId }) => {
    if (!positionId) {
      return;
    }
    const position = await models.position.findOne({ where: { id: positionId, tenantId } });
    if (!position || position.assessmentStatus === 'completed') {
      return;
    }
    if (position.assessmentStatus !== 'interviews_in_progress') {
      await position.update({ assessmentStatus: 'interviews_in_progress' });
    }
  };

  const markAnalysisCompleted = async position => {
    if (!position) {
      return;
    }
    if (position.assessmentStatus !== 'completed') {
      await position.update({ assessmentStatus: 'completed' });
    }
  };

  const listTasks = async (authenticatePayload, { positionId, changeTag, activityGroup, confidence } = {}) => {
    const { tenantId } = authenticatePayload;
    const where = { tenantId, positionId };
    if (changeTag && CHANGE_TAGS.includes(changeTag)) {
      where.changeTag = changeTag;
    }
    if (activityGroup) {
      where.activityGroup = activityGroup;
    }
    if (confidence) {
      where.confidence = confidence;
    }
    const rows = await models.positionTask.findAll({
      where,
      order: [
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ]
    });
    return { pageData: rows.map(row => (row.toJSON ? row.toJSON() : row)) };
  };

  const replaceTasks = async (authenticatePayload, { positionId, tasks = [], outlook, workforceStrategy, skill } = {}) => {
    const { tenantId } = authenticatePayload;
    const position = await models.position.findOne({ where: { id: positionId, tenantId } });
    if (!position) {
      throw new Error('未找到职位');
    }
    const existing = await models.positionTask.findAll({ where: { tenantId, positionId } });
    const byKey = new Map(existing.map(row => [`${row.activityGroup}::${row.title}`, row]));
    const kept = new Set();
    const list = Array.isArray(tasks) ? tasks : [];
    for (let index = 0; index < list.length; index += 1) {
      const item = list[index] || {};
      const title = String(item.title || '').trim();
      if (!title) {
        continue;
      }
      const activityGroup = String(item.activityGroup || 'A01');
      const baseDetail = item.detail && typeof item.detail === 'object' ? { ...item.detail } : {};
      // 顶层 value/investment/contentItems 写入 detail，方便 MCP 注入「任务价值与投入」与证据
      if (baseDetail.value == null && item.value != null && item.value !== '') {
        baseDetail.value = item.value;
      }
      if (baseDetail.investment == null && item.investment != null && item.investment !== '') {
        baseDetail.investment = item.investment;
      }
      if (!Array.isArray(baseDetail.contentItems) && Array.isArray(item.contentItems)) {
        baseDetail.contentItems = item.contentItems;
      }
      const aiExposure = ['high', 'medium', 'low'].includes(item.aiExposure) ? item.aiExposure : ['high', 'medium', 'low'].includes(baseDetail.aiExposure) ? baseDetail.aiExposure : null;
      const payload = {
        tenantId,
        positionId,
        activityGroup,
        sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : index,
        title,
        description: item.description || '',
        importanceNow: clampInt(item.importanceNow, 1, 5, 1),
        importanceFuture: clampInt(item.importanceFuture, 1, 5, 1),
        changeTag: CHANGE_TAGS.includes(item.changeTag) ? item.changeTag : mapSkillChange(item.change),
        confidence: ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'medium',
        workforceAction: ACTIONS.includes(item.workforceAction) ? item.workforceAction : null,
        detail: aiExposure ? Object.assign({}, baseDetail, { aiExposure }) : baseDetail
      };
      const key = `${activityGroup}::${title}`;
      const found = byKey.get(key);
      if (found) {
        await found.update(payload);
        kept.add(String(found.id));
      } else {
        const created = await models.positionTask.create(payload);
        kept.add(String(created.id));
      }
    }
    for (const row of existing) {
      if (!kept.has(String(row.id))) {
        await row.destroy();
      }
    }
    const positionPatch = {};
    if (outlook && typeof outlook === 'object') {
      positionPatch.outlook = outlook;
    }
    // 列表 deriveAiMix / 洞察回填依赖 position.skill.aiExposure；并刷新列表用 changeMagnitude
    if (Array.isArray(skill)) {
      positionPatch.skill = skill;
      const changes = skill.map(item => String(item?.change || '').toLowerCase());
      const mustBuild = changes.filter(item => item === 'must_build').length;
      const emergingOrNew = changes.filter(item => item === 'ai_emerging' || item === 'new').length;
      const enhanced = changes.filter(item => item === 'enhanced').length;
      if (mustBuild >= 1 || emergingOrNew >= 2) {
        positionPatch.changeMagnitude = 'high';
      } else if (emergingOrNew >= 1 || enhanced >= 1) {
        positionPatch.changeMagnitude = 'medium';
      } else {
        positionPatch.changeMagnitude = 'low';
      }
    }
    if (Object.keys(positionPatch).length) {
      await position.update(positionPatch);
    }
    if (Array.isArray(workforceStrategy)) {
      await models.positionWorkforceStrategy.destroy({ where: { tenantId, positionId } });
      for (let index = 0; index < workforceStrategy.length; index += 1) {
        const card = workforceStrategy[index] || {};
        if (!ACTIONS.includes(card.action)) {
          continue;
        }
        const scoreNum = card.score == null || card.score === '' ? NaN : Number(card.score);
        await models.positionWorkforceStrategy.create({
          tenantId,
          positionId,
          action: card.action,
          title: card.title || card.action,
          detail: card.detail || '',
          peopleCount: card.peopleCount == null ? null : Number(card.peopleCount),
          score: Number.isFinite(scoreNum) ? scoreNum : null,
          sortOrder: index
        });
      }
    }
    return listTasks(authenticatePayload, { positionId });
  };

  const outlookFromVerdict = verdict => {
    const data = verdict && typeof verdict === 'object' ? verdict : {};
    const impactRaw = data.impactScore ?? data.impact_score;
    const impactNum = impactRaw == null || impactRaw === '' ? NaN : Number(impactRaw);
    return {
      summary: data.summary || '',
      drivesSuccessNow: data.today ? [data.today] : [],
      howRoleChanging: data.future ? [data.future] : [],
      aiImpact: data.futureLabel || '',
      aiEfficiencyGain: normalizeAiEfficiencyGain(data.aiEfficiencyGain),
      impactScore: Number.isFinite(impactNum) ? Math.min(100, Math.max(0, Math.round(impactNum * 10) / 10)) : null
    };
  };

  const listStrategies = async (authenticatePayload, { positionId }) => {
    const rows = await models.positionWorkforceStrategy.findAll({
      where: { tenantId: authenticatePayload.tenantId, positionId },
      order: [['sortOrder', 'ASC']]
    });
    return rows.map(row => (row.toJSON ? row.toJSON() : row));
  };

  const ACTION_REASON = { BUILD: 'build', MOVE: 'move', BUY: 'hire', AUGMENT: 'tech' };

  /** 总览「优先行动」：按 workforce_strategy.score 降序取最高 N 条；按 readiness 评估完成，不看职位 status */
  const priorityActions = async (authenticatePayload, { limit = 6, assessmentStatus = 'completed' } = {}) => {
    const { tenantId } = authenticatePayload;
    const take = Math.min(Math.max(Number(limit) || 6, 1), 50);
    const assessmentList = String(assessmentStatus || 'completed')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);
    const positionWhere = {
      tenantId,
      status: { [Op.ne]: 'closed' },
      assessmentStatus: { [Op.in]: assessmentList.length ? assessmentList : ['completed'] }
    };
    const rows = await models.positionWorkforceStrategy.findAll({
      where: {
        tenantId,
        score: { [Op.ne]: null }
      },
      include: [
        {
          model: models.position,
          required: true,
          where: positionWhere,
          attributes: ['id', 'name', 'tenantOrgId', 'status']
        }
      ],
      order: [
        ['score', 'DESC'],
        ['sortOrder', 'ASC'],
        ['id', 'ASC']
      ],
      limit: take
    });

    const orgIds = [...new Set(rows.map(row => row.position?.tenantOrgId).filter(id => id != null && id !== '').map(String))];
    const orgNameById = new Map();
    if (orgIds.length && typeof fastify.tenant?.services?.org?.enums === 'function') {
      const orgEnums = await fastify.tenant.services.org.enums(authenticatePayload, { ids: orgIds });
      (orgEnums || []).forEach(org => {
        orgNameById.set(String(org.value), org.description || '');
      });
    }

    return {
      pageData: rows.map(row => {
        const plain = row.toJSON ? row.toJSON() : row;
        const position = plain.position || {};
        const orgId = position.tenantOrgId != null && position.tenantOrgId !== '' ? String(position.tenantOrgId) : null;
        return {
          id: String(plain.id),
          roleId: position.id != null ? String(position.id) : null,
          roleTitle: position.name || '-',
          department: (orgId && orgNameById.get(orgId)) || '-',
          action: plain.action,
          reason: ACTION_REASON[plain.action] || 'build',
          title: plain.title || plain.action,
          detail: plain.detail || '',
          score: plain.score == null ? null : Number(plain.score)
        };
      })
    };
  };

  return {
    markInterviewsInProgress,
    markAnalysisCompleted,
    listTasks,
    replaceTasks,
    outlookFromVerdict,
    listStrategies,
    priorityActions
  };
};
