/** 按招聘职位同步 AI 面试进度；失败抛出，由周期任务累计后暂停 */
module.exports = async (fastify, options, { task }) => {
  const jobId = String(task.input?.jobId || task.targetId);
  const result = await fastify.project.services.ta.syncJobInterviewsTask({ jobId });
  return Object.assign({ name: task.input?.name, jobId }, result);
};
