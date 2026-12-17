const isReadinessPublishedQuery = value => value === true || value === 'true' || value === '1' || value === 'published';

/** 与岗位转型列表筛选「状态 = 已发布」相同：评估完成且 status 为 published */
const readinessPublishedWhere = tenantId => ({ tenantId, assessmentStatus: 'completed', status: 'published' });

/** 列表「已发布」以外都算未发布（含评估完成但仍是草稿的岗位） */
const notListPublishedWhere = Op => ({
  [Op.not]: {
    [Op.and]: [{ assessmentStatus: 'completed' }, { status: 'published' }]
  }
});

const readinessPublishedPositionIds = async (models, Op, tenantId) => {
  const rows = await models.position.findAll({ where: readinessPublishedWhere(tenantId), attributes: ['id'] });
  return rows.map(row => String(row.id));
};

const readinessPublishedIdWhere = async (models, Op, tenantId) => {
  const ids = await readinessPublishedPositionIds(models, Op, tenantId);
  return { [Op.in]: ids.length ? ids : ['-1'] };
};

module.exports = {
  isReadinessPublishedQuery,
  readinessPublishedWhere,
  notListPublishedWhere,
  readinessPublishedPositionIds,
  readinessPublishedIdWhere
};
