const isReadinessPublishedQuery = value => value === true || value === 'true' || value === '1' || value === 'published';

/** 总览已发布：评估已完成。不看职位 status。 */
const readinessPublishedWhere = tenantId => ({ tenantId, assessmentStatus: 'completed' });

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
  readinessPublishedPositionIds,
  readinessPublishedIdWhere
};
