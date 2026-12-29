const fp = require('fastify-plugin');
const { renderTemplate } = require('@kne/message-template');
const { checkOfferTemplate, buildOfferLive, parseOfferLive, offerFieldsOf, offerValuesOf } = require('../utils/ta-offer-live');

const MAX_LIVE_MB = 50;
const TASK_TYPE = 'TaOfferSend';
const TASK_TARGET = 'ta-application';
const SEND_TIMEOUT_MS = 5 * 60 * 1000;
const PDF_MARGIN = '12mm';

const httpError = (message, statusCode = 400) => {
  throw Object.assign(new Error(message), { statusCode });
};

/** 日期格式跟随模版本身的语言 */
const languageOf = ({ subject, html }) => (/[\u4e00-\u9fa5]/.test(`${subject}${html}`) ? 'zh-CN' : 'en-US');

const fileNameOf = text => String(text || '').replace(/[/\\:*?"<>|\s]+/g, '-');

/** Offer 模版（.live 文件）与发送：正文显示 Offer 内容，附件为同一内容的 PDF */
module.exports = fp(async (fastify, options) => {
  const { models, services } = fastify[options.name];

  const requireTemplate = async (tenantId, id) => {
    const template = id ? await models.taOfferTemplate.findOne({ where: { id: String(id), tenantId: String(tenantId) } }) : null;
    if (!template) {
      httpError('Offer 模版不存在', 404);
    }
    return template;
  };

  // 各存储的 getFileBlob 返回类型不一致（S3 为流），统一按流读取
  const readLive = async fileId => {
    const stream = await fastify.fileManager.services.getFileStream({ id: fileId });
    const chunks = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > MAX_LIVE_MB * 1024 * 1024) {
        httpError(`.live 文件不能超过 ${MAX_LIVE_MB}MB`);
      }
      chunks.push(chunk);
    }
    return parseOfferLive(Buffer.concat(chunks));
  };

  const propsOf = async ({ tenantId, application }) => {
    const { themeColor, companyName, logoUrl, candidateName, jobName } = await services.ta.humanInterviewMailProps({
      tenantId,
      candidateName: application.taCandidate?.name,
      jobName: application.taJob?.name
    });
    return { themeColor, companyName, logoUrl, candidateName, jobName };
  };

  const list = async ({ tenantId }) => models.taOfferTemplate.findAll({ where: { tenantId: String(tenantId) }, order: [['createdAt', 'DESC']] });

  /** 新建模版时的起始内容，取系统自带的 Offer 通知 */
  const starter = async ({ tenantId, language }) => {
    const lang = language === 'en-US' ? 'en-US' : 'zh-CN';
    const template = await fastify.message?.models?.template?.findOne({ where: { code: `TAOFFER[${lang}]`, type: 0, level: 0 } });
    const { themeColor, companyName, logoUrl } = await services.ta.humanInterviewMailProps({ tenantId, language: lang });
    return { subject: template?.subject || '', html: template?.content || '', themeColor, companyName, logoUrl };
  };

  const create = async ({ tenantId, name, subject, html, author }) => {
    const title = String(name || '').trim();
    if (!title) {
      httpError('请填写模版名称');
    }
    const content = checkOfferTemplate({ subject, html });
    const buffer = buildOfferLive(Object.assign({ name: title }, content));
    const file = await fastify.fileManager.services.uploadToFileSystem({
      file: { filename: `${fileNameOf(title)}.live`, mimetype: 'application/zip', encoding: '7bit', buffer }
    });
    return models.taOfferTemplate.create({ tenantId, name: title, fileId: String(file.id), author: author || '' });
  };

  const upload = async ({ tenantId, fileId, filename, author }) => {
    if (!/\.live$/i.test(String(filename || ''))) {
      httpError('只支持 .live 格式的文件');
    }
    const { name } = await readLive(fileId);
    return models.taOfferTemplate.create({ tenantId, name: name || filename.replace(/\.live$/i, ''), fileId: String(fileId), author: author || '' });
  };

  const lastTaskOf = async applicationId => fastify.task.models.task.findOne({ where: { type: TASK_TYPE, targetType: TASK_TARGET, targetId: String(applicationId) }, order: [['createdAt', 'DESC']] });

  /** 填写项的初始值：上次发送时填的，没有则取职位信息 */
  const initialValues = async ({ tenantId, applicationId }) => {
    const application = await services.ta.requireApplication(tenantId, applicationId);
    const task = await lastTaskOf(applicationId);
    const { department, location, ownerName, ownerEmail } = application.taJob || {};
    return Object.assign({ department: department || '', workLocation: location || '', contactName: ownerName || '', contactInfo: ownerEmail || '' }, task?.input?.values);
  };

  const preview = async ({ tenantId, id, applicationId, values }) => {
    const template = await requireTemplate(tenantId, id);
    const application = await services.ta.requireApplication(tenantId, applicationId);
    const [content, props] = await Promise.all([readLive(template.fileId), propsOf({ tenantId, application })]);
    const fields = offerFieldsOf(content);
    Object.assign(props, offerValuesOf({ fields, values, language: languageOf(content) }).props);
    return { fields, subject: renderTemplate(content.subject, props, { type: 'text' }), html: renderTemplate(content.html, props) };
  };

  const toPdf = async (html, signal) => {
    try {
      const response = await fetch(fastify.config.HTML_TO_PDF_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: `<!doctype html><html><head><meta charset="utf-8" /></head><body style="margin:0;font-family:'PingFang SC',Arial,sans-serif">${html}</body></html>`,
          options: { printBackground: true, displayHeaderFooter: false, margin: { top: PDF_MARGIN, right: PDF_MARGIN, bottom: PDF_MARGIN, left: PDF_MARGIN } }
        }),
        signal
      });
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!response.ok || buffer.subarray(0, 4).toString() !== '%PDF') {
        throw new Error(`unexpected response ${response.status}`);
      }
      return buffer;
    } catch (e) {
      fastify.log.error(`TA offer pdf: ${e.message}`);
      return httpError(signal.aborted ? '生成 Offer PDF 超过 5 分钟，邮件没有发送' : 'Offer PDF 生成失败，邮件没有发送');
    }
  };

  // 发信组件按 code 取模版，发送前把 .live 里的内容写成该租户的一份邮件模版
  const syncMailTemplate = async ({ tenantId, template, subject, html }) => {
    const where = { code: `TAOFFERTEMPLATE[${template.id}]`, type: 0, level: 1, tenantId: String(tenantId) };
    const values = { subject, content: html, status: 0, name: template.name };
    const row = await fastify.message.models.template.findOne({ where });
    if (row) {
      await row.update(values);
    } else {
      await fastify.message.models.template.create(Object.assign({}, where, values));
    }
    return { code: where.code, level: where.level };
  };

  const requireSendable = async ({ tenantId, application, templateId, values, email }) => {
    const to = String(email || application.taCandidate?.email || '').trim();
    if (!to) {
      httpError('没有收件邮箱，无法发送 Offer');
    }
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) {
      httpError('收件邮箱格式不正确');
    }
    const template = await requireTemplate(tenantId, templateId);
    const content = await readLive(template.fileId);
    const { props, missing } = offerValuesOf({ fields: offerFieldsOf(content), values, language: languageOf(content) });
    if (missing.length) {
      httpError(`请填写：${missing.join('、')}`);
    }
    return { template, content, values: props, to };
  };

  /** 创建发送任务并立即执行；没有立即执行成功的由任务调度补上 */
  const startTask = async ({ tenantId, application, templateId, values, email, actor }) => {
    const task = await fastify.task.services.create({
      type: TASK_TYPE,
      targetId: String(application.id),
      targetType: TASK_TARGET,
      runnerType: 'system',
      timeout: SEND_TIMEOUT_MS,
      input: {
        name: `发送 Offer：${application.taCandidate.name || ''} / ${application.taJob?.name || ''}`,
        tenantId: String(tenantId),
        applicationId: String(application.id),
        templateId: String(templateId),
        values: values || {},
        email: email || '',
        actor: actor || '',
        fromStage: application.stage
      }
    });
    fastify.task.services
      .claimTask(task)
      .then(claimed => (claimed ? fastify.task.services.processSystemTask(claimed, { claimed: true }) : null))
      .catch(e => fastify.log.error(`TA offer task ${task.id} run failed: ${e.message}`));
    return task;
  };

  /** 最近一次发送失败的原因；任务记录里带堆栈，只取第一行 */
  const failureOf = async applicationId => {
    const task = await lastTaskOf(applicationId);
    return typeof task?.error === 'string' ? task.error.split('\n')[0].replace(/^\w*Error: /, '') : '';
  };

  const runTask = async task => {
    const { tenantId, applicationId, templateId, values: input, email } = task.input;
    const signal = AbortSignal.timeout(Math.max(0, new Date(task.startedAt).getTime() + SEND_TIMEOUT_MS - Date.now()));
    const application = await services.ta.requireApplication(tenantId, applicationId);
    const { template, content, values, to } = await requireSendable({ tenantId, application, templateId, values: input, email });
    const candidate = application.taCandidate;
    const props = Object.assign(await propsOf({ tenantId, application }), values);
    const pdf = await toPdf(renderTemplate(content.html, props), signal);
    // 已取消或已超时的任务不能再把邮件发出去
    await task.reload();
    if (task.status !== 'running') {
      httpError('发送任务已结束，邮件没有发送');
    }
    const mail = await syncMailTemplate({ tenantId, template, subject: content.subject, html: content.html });
    const record = await fastify.message.services.sendMessage(
      Object.assign({ name: to, type: 0, tenantId, props }, mail, {
        options: { attachments: [{ filename: `Offer-${fileNameOf(candidate.name)}.pdf`, content: pdf, contentType: 'application/pdf' }] }
      })
    );
    // 发信组件失败时不抛错，只在记录里标记
    if (!record || Number(record.status) !== 0) {
      httpError('Offer 邮件发送失败');
    }
    return { recordId: String(record.id) };
  };

  Object.assign(services, { taOffer: { list, starter, create, upload, initialValues, preview, requireSendable, startTask, runTask, failureOf } });
});
