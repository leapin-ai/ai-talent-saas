/** 扫描并发送即将开始的人工面试提醒；单条失败由 sendReminders 自行计数 */
module.exports = async (fastify, options, { task }) => {
  const result = await fastify.project.services.taInterview.sendReminders();
  return Object.assign({ name: task.input?.name || 'TA 面试提醒' }, result);
};
