const { NOT_READY_MESSAGE } = require('../../utils/readiness-interview-adapter');

/** 按租户从 AI 面试回收就绪度答卷；接口尚未就绪时跳过，不记失败 */
module.exports = async (fastify, options, { task }) => {
  const tenantId = String(task.input?.tenantId || task.targetId);
  try {
    const summary = await fastify.project.services.readinessSend.syncAnswers({ tenantId });
    return Object.assign({ name: task.input?.name, tenantId }, summary);
  } catch (e) {
    if (e.message === NOT_READY_MESSAGE) {
      return { name: task.input?.name, tenantId, skipped: true, reason: e.message };
    }
    throw e;
  }
};
