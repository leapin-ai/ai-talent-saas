const FEEDBACK_TYPES = ['action_plan', 'skills_changes', 'tasks_changes'];
const FEEDBACK_STATUSES = ['open', 'resolved', 'closed'];

/** 就绪度报告反馈（员工档案 Feedback）CRUD */
module.exports = ({ models, Op, fastify }) => {
  const tenantUserModel = () => fastify.tenant?.models?.tenantUser;

  const enrichFeedback = (row, { employee, position, reporter } = {}) => {
    const plain = row?.toJSON ? row.toJSON() : row || {};
    return {
      id: plain.id,
      type: plain.type,
      comment: plain.comment || '',
      employeeId: plain.employeeId,
      employeeName: employee?.name || employee?.nameEn || '',
      employeePhone: employee?.phone || '',
      employeeEmail: employee?.email || '',
      positionId: plain.positionId || null,
      positionName: position?.name || '',
      reportedBy: plain.reportedBy || null,
      reporterName: reporter?.name || reporter?.email || '',
      status: plain.status || 'open',
      resolvedAt: plain.resolvedAt || null,
      resolvedBy: plain.resolvedBy || null,
      resolveNote: plain.resolveNote || '',
      options: plain.options || {},
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt
    };
  };

  const reportReadinessFeedback = async (authenticatePayload, { employeeId, positionId, type, comment, options } = {}) => {
    const { tenantId, id: tenantUserId } = authenticatePayload;
    if (!employeeId) {
      throw new Error('员工ID不能为空');
    }
    if (String(employeeId).startsWith('draft-')) {
      throw new Error('草稿员工无法提交反馈');
    }
    if (!FEEDBACK_TYPES.includes(type)) {
      throw new Error('请选择反馈类型');
    }
    const note = typeof comment === 'string' ? comment.trim().slice(0, 1000) : '';
    if (!note) {
      throw new Error('请填写反馈内容');
    }
    const employee = await models.employee.findByPk(employeeId);
    if (!employee || employee.tenantId !== tenantId) {
      throw new Error('未找到员工');
    }
    let position = null;
    if (positionId != null && String(positionId).trim() !== '') {
      position = await models.position.findByPk(String(positionId));
      if (position && String(position.tenantId) !== String(tenantId)) {
        position = null;
      }
    }
    const row = await models.readinessFeedback.create({
      tenantId,
      employeeId: String(employeeId),
      positionId: position ? String(position.id) : null,
      type,
      comment: note,
      reportedBy: tenantUserId || null,
      status: 'open',
      options: options && typeof options === 'object' && !Array.isArray(options) ? options : {}
    });
    return enrichFeedback(row, {
      employee: employee.get({ plain: true }),
      position: position ? position.get({ plain: true }) : null
    });
  };

  const findReporters = async ids => {
    const model = tenantUserModel();
    if (!ids.length || !model) {
      return [];
    }
    return model.findAll({ where: { id: { [Op.in]: ids } }, attributes: ['id', 'name', 'email'] });
  };

  const listReadinessFeedback = async (authenticatePayload, { filter = {}, perPage = 20, currentPage = 1 } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!tenantId) {
      throw new Error('未登录租户用户');
    }
    const whereQuery = { tenantId };
    if (filter.status && FEEDBACK_STATUSES.includes(filter.status)) {
      whereQuery.status = filter.status;
    }
    if (filter.type && FEEDBACK_TYPES.includes(filter.type)) {
      whereQuery.type = filter.type;
    }
    if (filter.employeeId) {
      whereQuery.employeeId = String(filter.employeeId);
    }
    if (filter.positionId) {
      whereQuery.positionId = String(filter.positionId);
    }
    if (filter.keyword) {
      const keyword = `%${String(filter.keyword).trim()}%`;
      const matchedEmployees = await models.employee.findAll({
        where: {
          tenantId,
          [Op.or]: [{ name: { [Op.like]: keyword } }, { email: { [Op.like]: keyword } }, { phone: { [Op.like]: keyword } }]
        },
        attributes: ['id']
      });
      const matchedIds = matchedEmployees.map(item => String(item.id));
      const commentOr = [{ comment: { [Op.like]: keyword } }];
      whereQuery[Op.or] = matchedIds.length ? [{ employeeId: { [Op.in]: matchedIds } }, ...commentOr] : commentOr;
    }

    const pageSize = Math.min(Math.max(Number(perPage) || 20, 1), 100);
    const page = Math.max(Number(currentPage) || 1, 1);
    const { count, rows } = await models.readinessFeedback.findAndCountAll({
      where: whereQuery,
      offset: pageSize * (page - 1),
      limit: pageSize,
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC']
      ]
    });

    const uniqueIds = key => [
      ...new Set(
        rows
          .map(row => row[key])
          .filter(Boolean)
          .map(String)
      )
    ];
    const employeeIds = uniqueIds('employeeId');
    const positionIds = uniqueIds('positionId');
    const reporterIds = uniqueIds('reportedBy');

    const [employees, positions, reporters] = await Promise.all([
      employeeIds.length
        ? models.employee.findAll({
            where: { tenantId, id: { [Op.in]: employeeIds } },
            attributes: ['id', 'name', 'nameEn', 'phone', 'email']
          })
        : [],
      positionIds.length
        ? models.position.findAll({
            where: { tenantId, id: { [Op.in]: positionIds } },
            attributes: ['id', 'name']
          })
        : [],
      findReporters(reporterIds)
    ]);
    const toMap = list => new Map(list.map(item => [String(item.id), item.get({ plain: true })]));
    const employeeMap = toMap(employees);
    const positionMap = toMap(positions);
    const reporterMap = toMap(reporters);

    return {
      pageData: rows.map(row =>
        enrichFeedback(row, {
          employee: employeeMap.get(String(row.employeeId)),
          position: row.positionId ? positionMap.get(String(row.positionId)) : null,
          reporter: row.reportedBy ? reporterMap.get(String(row.reportedBy)) : null
        })
      ),
      totalCount: count
    };
  };

  const getReadinessFeedbackDetail = async (authenticatePayload, { id } = {}) => {
    const { tenantId } = authenticatePayload;
    if (!id) {
      throw new Error('ID不能为空');
    }
    const row = await models.readinessFeedback.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new Error('反馈不存在');
    }
    const [employee, position, reporters] = await Promise.all([models.employee.findByPk(row.employeeId), row.positionId ? models.position.findByPk(row.positionId) : null, findReporters(row.reportedBy ? [String(row.reportedBy)] : [])]);
    return enrichFeedback(row, {
      employee: employee ? employee.get({ plain: true }) : null,
      position: position ? position.get({ plain: true }) : null,
      reporter: reporters[0] ? reporters[0].get({ plain: true }) : null
    });
  };

  const resolveReadinessFeedback = async (authenticatePayload, { id, status = 'resolved', resolveNote } = {}) => {
    const { tenantId, id: userId } = authenticatePayload;
    if (!id) {
      throw new Error('ID不能为空');
    }
    if (!FEEDBACK_STATUSES.includes(status)) {
      throw new Error('状态不正确');
    }
    const row = await models.readinessFeedback.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new Error('反馈不存在');
    }
    const payload = {
      status,
      resolveNote: typeof resolveNote === 'string' ? resolveNote.trim().slice(0, 2000) : row.resolveNote || ''
    };
    if (status === 'open') {
      payload.resolvedAt = null;
      payload.resolvedBy = null;
    } else {
      payload.resolvedAt = new Date();
      payload.resolvedBy = userId || null;
    }
    await row.update(payload);
    return getReadinessFeedbackDetail(authenticatePayload, { id: row.id });
  };

  return {
    reportReadinessFeedback,
    listReadinessFeedback,
    getReadinessFeedbackDetail,
    resolveReadinessFeedback
  };
};

module.exports.FEEDBACK_TYPES = FEEDBACK_TYPES;
module.exports.FEEDBACK_STATUSES = FEEDBACK_STATUSES;
