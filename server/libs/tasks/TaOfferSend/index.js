/**
 * 发送 Offer：生成 PDF 并发出邮件。
 * input = { name, tenantId, applicationId, templateId, actor, fromStage }
 * 成功 / 失败 / 取消后的状态由 handlers.js 写回候选人申请
 */
module.exports = async (fastify, options, { task }) => fastify.project.services.taOffer.runTask(task);
