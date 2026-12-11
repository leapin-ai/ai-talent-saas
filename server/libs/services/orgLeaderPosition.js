const fp = require('fastify-plugin');
const { buildLeaderLookupMaps, resolveOrgLeaderEmployees } = require('../utils/resolve-org-leader-employees');
const { collectOrgSubtreeIds } = require('../utils/employee-department');

module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];
  const { Op } = fastify.sequelize.Sequelize;
  const orgModelOf = () => fastify.tenant?.models?.org;
  const tenantServices = () => fastify.tenant.services;

  const mergeOrgOptions = (current, patch) => Object.assign({}, current && typeof current === 'object' ? current : {}, patch);

  const clearLeaderPositionRefs = async ({ tenantId, positionId }) => {
    const orgModel = orgModelOf();
    if (!orgModel || positionId == null || positionId === '') {
      return { cleared: 0 };
    }
    const pid = String(positionId);
    const orgs = await orgModel.findAll({ where: { tenantId } });
    let cleared = 0;
    for (const org of orgs) {
      const opts = org.options && typeof org.options === 'object' ? org.options : {};
      if (opts.leaderPositionId == null || String(opts.leaderPositionId) !== pid) {
        continue;
      }
      const next = Object.assign({}, opts);
      delete next.leaderPositionId;
      await org.update({ options: next });
      cleared += 1;
    }
    return { cleared };
  };

  /**
   * 设置组织业务负责人岗位；单人任职且已关联用户时回写 leaderUserId（autoEnroll）。
   */
  const setOrgLeaderPosition = async (authenticatePayload, { id, leaderPositionId }) => {
    const { tenantId } = authenticatePayload;
    const orgModel = orgModelOf();
    if (!orgModel) {
      throw new Error('组织模型不可用');
    }
    const org = await orgModel.findByPk(id);
    if (!org || String(org.tenantId) !== String(tenantId)) {
      throw new Error('未找到组织');
    }

    let nextPositionId = null;
    if (leaderPositionId != null && leaderPositionId !== '') {
      nextPositionId = String(typeof leaderPositionId === 'object' ? leaderPositionId.id : leaderPositionId);
      const position = await models.position.findOne({ where: { tenantId, id: nextPositionId } });
      if (!position) {
        throw new Error('未找到岗位');
      }
      const allOrgs = await orgModel.findAll({ where: { tenantId }, attributes: ['id', 'parentId'] });
      const subtree = collectOrgSubtreeIds(
        allOrgs.map(item => ({
          id: String(item.id),
          parentId: item.parentId != null && item.parentId !== '' ? String(item.parentId) : null
        })),
        String(org.id)
      );
      const posOrgId = position.tenantOrgId != null && position.tenantOrgId !== '' ? String(position.tenantOrgId) : null;
      if (!posOrgId || !subtree.has(posOrgId)) {
        throw new Error('负责人岗位必须属于该组织或其下级部门');
      }
    }

    const currentOptions = org.options && typeof org.options === 'object' ? org.options : {};
    const nextOptions = mergeOrgOptions(currentOptions, {});
    if (nextPositionId) {
      nextOptions.leaderPositionId = nextPositionId;
    } else {
      delete nextOptions.leaderPositionId;
    }
    await org.update({ options: nextOptions });

    let leaderUserSync = 'skipped_empty';
    const employees = await models.employee.findAll({
      where: { tenantId, status: { [Op.notIn]: ['RESIGN', 'RETIRE'] } },
      attributes: ['id', 'name', 'tenantUserId', 'options']
    });
    const lookup = buildLeaderLookupMaps(employees.map(item => (item.toJSON ? item.toJSON() : item)));
    const resolved = resolveOrgLeaderEmployees(
      { leaderUserId: org.leaderUserId, options: nextOptions, leaderPositionId: nextPositionId },
      lookup
    );

    if (resolved.status === 'single' && resolved.employees[0]?.tenantUserId) {
      const leaderUserId = String(resolved.employees[0].tenantUserId);
      await tenantServices().org.save({
        tenantId,
        id: String(org.id),
        leaderUserId
      });
      leaderUserSync = 'synced';
    } else if (resolved.status === 'multiple') {
      leaderUserSync = 'skipped_ambiguous';
    } else if (nextPositionId) {
      leaderUserSync = 'skipped_empty';
    } else {
      leaderUserSync = 'cleared_position';
    }

    const fresh = await orgModel.findByPk(id);
    return {
      org: fresh,
      leaderUserSync,
      leaderEmployeeIds: resolved.employees.map(emp => String(emp.id)),
      leaderResolveStatus: resolved.status
    };
  };

  Object.assign(fastify[options.name].services, {
    orgLeaderPosition: {
      setOrgLeaderPosition,
      clearLeaderPositionRefs
    }
  });
});
