/** 任务发布之后的阶段。职位 status 不参与判断。 */
const PUBLISHED_STAGES = ['role_similarity', 'done'];

const isReadinessPublishedQuery = value => value === true || value === 'true' || value === '1' || value === 'published';

/**
 * 每个岗位只看最新一条 readiness 流程。
 * 阶段已离开「任务发布」进入相似度或完成，视为已发布。
 */
const readinessPublishedPositionIds = async (models, Op, tenantId) => {
  if (!models.readinessRun) {
    return [];
  }
  const runs = await models.readinessRun.findAll({
    where: {
      tenantId,
      positionId: { [Op.ne]: null }
    },
    attributes: ['id', 'positionId', 'stage', 'createdAt'],
    order: [
      ['createdAt', 'DESC'],
      ['id', 'DESC']
    ]
  });
  const latestStage = new Map();
  runs.forEach(run => {
    const id = String(run.positionId);
    if (!latestStage.has(id)) {
      latestStage.set(id, run.stage);
    }
  });
  return [...latestStage.entries()].filter(([, stage]) => PUBLISHED_STAGES.includes(stage)).map(([id]) => id);
};

const readinessPublishedIdWhere = async (models, Op, tenantId) => {
  const ids = await readinessPublishedPositionIds(models, Op, tenantId);
  return { [Op.in]: ids.length ? ids : ['-1'] };
};

module.exports = {
  PUBLISHED_STAGES,
  isReadinessPublishedQuery,
  readinessPublishedPositionIds,
  readinessPublishedIdWhere
};
