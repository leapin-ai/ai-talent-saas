/** 给指定面试发送开始前提醒；没有 interviewId 的遗留扫描任务仍走整批发送 */
module.exports = async (fastify, options, { task }) => {
  const interviewId = task.input?.interviewId || (task.targetType === 'taInterview' ? task.targetId : null);
  if (interviewId) {
    const result = await fastify.project.services.taInterview.sendReminderTask({
      interviewId,
      tenantId: task.input?.tenantId
    });
    return Object.assign({ name: task.input?.name || 'TA 面试提醒' }, result);
  }
  const result = await fastify.project.services.taInterview.sendReminders();
  return Object.assign({ name: task.input?.name || 'TA 面试提醒' }, result);
};
