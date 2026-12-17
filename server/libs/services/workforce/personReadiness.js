const {
  READINESS_STATUS,
  clampInt
} = require('./constants');

/** 员工任务就绪度读写与 skill→taskReadiness 映射（不补建岗位任务） */
module.exports = ({ models, services, Op, fastify }) => {
  const deriveReadinessStatus = (current, required) => {
    if (current >= required && required > 0 && current > required) {
      return 'above';
    }
    if (current >= required) {
      return 'onTarget';
    }
    if (required - current >= 2) {
      return 'critical';
    }
    return 'gap';
  };

  const getTaskReadiness = async (authenticatePayload, { positionId, employeeId, status, activityGroup } = {}) => {
    const { tenantId } = authenticatePayload;
    const where = { tenantId, positionId, employeeId };
    if (status && READINESS_STATUS.includes(status)) {
      where.status = status;
    }
    const rows = await models.employeeTaskReadiness.findAll({
      where,
      include: [{ model: models.positionTask, required: true }],
      order: [['id', 'ASC']]
    });
    const pageData = rows
      .map(row => {
        const plain = row.toJSON ? row.toJSON() : row;
        const task = plain.positionTask || {};
        // 个人任务 = 岗位任务 − AI 新兴任务
        if (task.changeTag === 'ai_emerging') {
          return null;
        }
        if (activityGroup && task.activityGroup !== activityGroup) {
          return null;
        }
        return {
          id: plain.id,
          taskId: plain.taskId || plain.positionTaskId,
          current: plain.current,
          required: plain.required,
          status: plain.status,
          confidence: plain.confidence,
          title: task.title,
          activityGroup: task.activityGroup,
          changeTag: task.changeTag,
          importanceNow: task.importanceNow,
          importanceFuture: task.importanceFuture
        };
      })
      .filter(Boolean);
    return { pageData };
  };

  const replaceTaskReadiness = async (authenticatePayload, { positionId, employeeId, rows = [] } = {}) => {
    const { tenantId } = authenticatePayload;
    const list = Array.isArray(rows) ? rows : [];
    for (const item of list) {
      const rawTaskId = item.taskId || item.positionTaskId;
      // taskId 必须是 bigint；拒绝 skill-* 等字符串，避免 invalid input syntax for type bigint
      const taskId = rawTaskId != null && /^\d+$/.test(String(rawTaskId).trim()) ? String(rawTaskId).trim() : null;
      if (!taskId) {
        continue;
      }
      const current = clampInt(item.current, 0, 5, 0);
      const required = clampInt(item.required, 0, 5, 0);
      const status = READINESS_STATUS.includes(item.status) ? item.status : deriveReadinessStatus(current, required);
      const confidence = ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'medium';
      const found = await models.employeeTaskReadiness.findOne({
        where: { tenantId, employeeId, taskId }
      });
      const payload = { tenantId, positionId, employeeId, taskId, current, required, status, confidence };
      if (found) {
        await found.update(payload);
      } else {
        await models.employeeTaskReadiness.create(payload);
      }
    }
    return getTaskReadiness(authenticatePayload, { positionId, employeeId });
  };

  // 由 skills 补建的 Imported 任务，若已无任何员工就绪度引用则删除，避免旧 AI 技能名残留在岗位上
  const removeOrphanImportedTasks = async ({ tenantId, positionId }) => {
    const imported = await models.positionTask.findAll({
      where: { tenantId, positionId, activityGroup: 'Imported' }
    });
    if (!imported.length) {
      return;
    }
    const referenced = await models.employeeTaskReadiness.findAll({
      attributes: ['taskId'],
      where: { tenantId, taskId: { [Op.in]: imported.map(task => String(task.id)) } }
    });
    const referencedIds = new Set(referenced.map(row => String(row.taskId)));
    for (const task of imported) {
      if (referencedIds.has(String(task.id))) {
        continue;
      }
      if (models.evidenceTaskLink) {
        await models.evidenceTaskLink.destroy({ where: { tenantId, positionTaskId: String(task.id) } });
      }
      await task.destroy();
    }
  };

  const importSkillReadiness = async (authenticatePayload, { positionId, employeeId, skills = [], replace = false } = {}) => {
    const { tenantId } = authenticatePayload;
    const skillList = Array.isArray(skills) ? skills : [];
    const skillTitle = skill => (typeof skill?.name === 'string' && skill.name.trim()) || (typeof skill?.title === 'string' && skill.title.trim()) || '';

    let tasks = await models.positionTask.findAll({
      where: { tenantId, positionId }
    });
    const byTitle = new Map(tasks.map(task => [String(task.title).trim().toLowerCase(), task]));

    const rows = skillList
      .map(skill => {
        const title = skillTitle(skill);
        if (!title) {
          return null;
        }
        const task = byTitle.get(title.toLowerCase());
        if (!task || task.changeTag === 'ai_emerging') {
          return null;
        }
        return {
          taskId: task.id,
          current: skill.current,
          required: skill.required,
          status: skill.status,
          confidence: skill.confidence || 'medium'
        };
      })
      .filter(Boolean);
    if (!rows.length) {
      return { pageData: [], unmapped: true };
    }
    if (replace) {
      await models.employeeTaskReadiness.destroy({
        where: { tenantId, positionId, employeeId, taskId: { [Op.notIn]: rows.map(row => String(row.taskId)) } }
      });
      await removeOrphanImportedTasks({ tenantId, positionId });
    }
    return replaceTaskReadiness(authenticatePayload, { positionId, employeeId, rows });
  };

  return {
    getTaskReadiness,
    replaceTaskReadiness,
    importSkillReadiness
  };
};
