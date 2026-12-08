
/** 证据项与任务证据关联 */
module.exports = ({ models, services, Op, fastify }) => {
  const listEvidence = async (authenticatePayload, { employeeId, sourceType, taskId } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!employeeId) {
      throw new Error('员工ID不能为空');
    }
    const where = { tenantId, employeeId };
    if (sourceType) {
      where.sourceType = sourceType;
    }

    let rows;
    const hasTaskFilter = taskId != null && String(taskId).trim() !== '';
    const numericTaskId = hasTaskFilter && /^\d+$/.test(String(taskId).trim()) ? String(taskId).trim() : null;
    if (hasTaskFilter && !numericTaskId) {
      // 非 bigint（如 skill-*）不当作任务过滤，避免 PG invalid input syntax for type bigint
      return { pageData: [] };
    }
    if (numericTaskId && models.evidenceTaskLink) {
      const links = await models.evidenceTaskLink.findAll({
        where: { tenantId, positionTaskId: numericTaskId },
        include: [
          {
            model: models.evidenceItem,
            required: true,
            where: { tenantId, employeeId }
          }
        ],
        order: [['id', 'DESC']]
      });
      rows = links.map(link => {
        const plain = link.toJSON ? link.toJSON() : link;
        const item = plain.evidenceItem || {};
        return Object.assign({}, item, {
          linkId: plain.id,
          taskId: numericTaskId
        });
      });
    } else {
      rows = await models.evidenceItem.findAll({
        where,
        order: [
          ['capturedAt', 'DESC'],
          ['id', 'DESC']
        ]
      });
      rows = rows.map(row => (row.toJSON ? row.toJSON() : row));
    }

    return { pageData: rows, totalCount: rows.length };
  };

  const SOURCE_TYPES = ['cv', 'linkedin', 'ai_interview', 'interview', 'project', 'certification', 'jd', 'performance', 'external', 'profile'];

  const normalizeEvidenceItem = item => {
    if (!item || typeof item !== 'object') {
      return null;
    }
    const summary = typeof item.summary === 'string' ? item.summary.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!summary && !title) {
      return null;
    }
    const sourceType = SOURCE_TYPES.includes(item.sourceType) ? item.sourceType : 'profile';
    return {
      id: item.id ? String(item.id) : null,
      sourceType,
      title: title || summary.slice(0, 80),
      summary: summary || title,
      fileId: item.fileId ? String(item.fileId) : null,
      uri: item.uri ? String(item.uri) : null,
      confidence: ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : null
    };
  };

  /**
   * 替换某任务下的证据：写入/更新证据项，并重建 task 关联。
   */
  const replaceTaskEvidence = async (authenticatePayload, { employeeId, taskId, items = [] } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!employeeId || !taskId) {
      throw new Error('员工与任务不能为空');
    }
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || String(employee.tenantId) !== String(tenantId)) {
      throw new Error('未找到员工');
    }
    const task = await models.positionTask.findByPk(String(taskId));
    if (!task || String(task.tenantId) !== String(tenantId)) {
      throw new Error('未找到岗位任务');
    }

    const list = (Array.isArray(items) ? items : []).map(normalizeEvidenceItem).filter(Boolean);

    const existingLinks = await models.evidenceTaskLink.findAll({
      where: { tenantId, positionTaskId: String(taskId) },
      include: [
        {
          model: models.evidenceItem,
          required: false,
          where: { employeeId: String(employeeId) }
        }
      ]
    });

    const keepEvidenceIds = new Set();
    const nextLinks = [];

    for (const item of list) {
      let evidence;
      if (item.id) {
        evidence = await models.evidenceItem.findOne({
          where: { id: item.id, tenantId, employeeId: String(employeeId) }
        });
      }
      if (evidence) {
        await evidence.update({
          sourceType: item.sourceType,
          title: item.title,
          summary: item.summary,
          fileId: item.fileId,
          uri: item.uri,
          confidence: item.confidence,
          capturedAt: evidence.capturedAt || new Date()
        });
      } else {
        evidence = await models.evidenceItem.create({
          tenantId,
          employeeId: String(employeeId),
          sourceType: item.sourceType,
          title: item.title,
          summary: item.summary,
          fileId: item.fileId,
          uri: item.uri,
          confidence: item.confidence,
          capturedAt: new Date()
        });
      }
      keepEvidenceIds.add(String(evidence.id));
      nextLinks.push(String(evidence.id));
    }

    for (const link of existingLinks) {
      const plain = link.toJSON ? link.toJSON() : link;
      const evidenceId = String(plain.evidenceItemId || plain.evidenceItem?.id || '');
      const belongsToEmployee = plain.evidenceItem && String(plain.evidenceItem.employeeId) === String(employeeId);
      if (!belongsToEmployee && plain.evidenceItem) {
        continue;
      }
      // 无 include 命中时仍按 evidenceItemId 查属主
      if (!plain.evidenceItem && evidenceId) {
        const owned = await models.evidenceItem.findOne({
          where: { id: evidenceId, tenantId, employeeId: String(employeeId) }
        });
        if (!owned) {
          continue;
        }
      }
      if (!keepEvidenceIds.has(evidenceId)) {
        await link.destroy();
      }
    }

    for (const evidenceId of nextLinks) {
      const found = await models.evidenceTaskLink.findOne({
        where: { tenantId, evidenceItemId: evidenceId, positionTaskId: String(taskId) }
      });
      if (!found) {
        await models.evidenceTaskLink.create({
          tenantId,
          evidenceItemId: evidenceId,
          positionTaskId: String(taskId)
        });
      }
    }

    return listEvidence(authenticatePayload, { employeeId, taskId });
  };

  /**
   * 保存员工通用证据（档案来源区）；可选关联多个 taskIds。
   */
  const saveEvidence = async (authenticatePayload, { employeeId, id, sourceType, title, summary, fileId, uri, confidence, taskIds } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!employeeId) {
      throw new Error('员工ID不能为空');
    }
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || String(employee.tenantId) !== String(tenantId)) {
      throw new Error('未找到员工');
    }
    const normalized = normalizeEvidenceItem({ id, sourceType, title, summary, fileId, uri, confidence });
    if (!normalized) {
      throw new Error('请填写证据标题或摘要');
    }

    let row;
    if (normalized.id) {
      row = await models.evidenceItem.findOne({
        where: { id: normalized.id, tenantId, employeeId: String(employeeId) }
      });
      if (!row) {
        throw new Error('证据不存在');
      }
      await row.update({
        sourceType: normalized.sourceType,
        title: normalized.title,
        summary: normalized.summary,
        fileId: normalized.fileId,
        uri: normalized.uri,
        confidence: normalized.confidence
      });
    } else {
      row = await models.evidenceItem.create({
        tenantId,
        employeeId: String(employeeId),
        sourceType: normalized.sourceType,
        title: normalized.title,
        summary: normalized.summary,
        fileId: normalized.fileId,
        uri: normalized.uri,
        confidence: normalized.confidence,
        capturedAt: new Date()
      });
    }

    const linkTaskIds = Array.isArray(taskIds) ? taskIds.map(String).filter(Boolean) : [];
    for (const taskId of linkTaskIds) {
      const found = await models.evidenceTaskLink.findOne({
        where: { tenantId, evidenceItemId: row.id, positionTaskId: taskId }
      });
      if (!found) {
        await models.evidenceTaskLink.create({
          tenantId,
          evidenceItemId: row.id,
          positionTaskId: taskId
        });
      }
    }

    return row.toJSON ? row.toJSON() : row;
  };

  const removeEvidence = async (authenticatePayload, { id, employeeId } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('证据ID不能为空');
    }
    const where = { id: String(id), tenantId };
    if (employeeId) {
      where.employeeId = String(employeeId);
    }
    const row = await models.evidenceItem.findOne({ where });
    if (!row) {
      throw new Error('证据不存在');
    }
    await row.destroy();
    return { id: String(id) };
  };

  return {
    listEvidence,
    replaceTaskEvidence,
    saveEvidence,
    removeEvidence
  };
};
