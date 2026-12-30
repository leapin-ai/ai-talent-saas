const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const AdmZip = require('adm-zip');
const Fastify = require('fastify');
const { renderTemplate } = require('@kne/message-template');
const taService = require('../../libs/services/ta');
const taOfferService = require('../../libs/services/taOffer');
const { buildOfferLive, parseOfferLive } = require('../../libs/utils/ta-offer-live');

const template = { name: '标准 Offer', subject: 'Offer：{{ jobName }}', html: '<p>您好，{{ candidateName }}</p>' };

const application = { id: '5', stage: 'offer', taCandidate: { name: '张三', email: 'a@b.c' }, taJob: { name: '工程师' } };

const taskOf = (data = {}) => Object.assign({ status: 'running', startedAt: new Date(), input: { tenantId: 't', applicationId: '5', templateId: '1' }, reload: async () => {} }, data);

const setup = async ({ status = 0, pdf = '%PDF-1.4', target = application } = {}) => {
  const files = {};
  const rows = [];
  const sent = [];
  const fastify = Fastify();
  fastify.decorate('config', { HTML_TO_PDF_API: 'http://print.test/pdf' });
  fastify.decorate('fileManager', {
    services: {
      uploadToFileSystem: async ({ file }) => {
        files.f1 = file.buffer;
        return { id: 'f1' };
      },
      getFileStream: async ({ id }) => Readable.from([files[id]])
    }
  });
  fastify.decorate('message', {
    models: { template: { findOne: async () => null, create: async () => {} } },
    services: {
      sendMessage: async data => {
        sent.push(data);
        return { id: 'm1', status };
      }
    }
  });
  fastify.decorate('ta', {
    models: {
      taOfferTemplate: {
        create: async data => {
          const row = Object.assign({ id: '1' }, data);
          rows.push(row);
          return row;
        },
        findOne: async ({ where }) => rows.find(row => row.id === where.id && row.tenantId === where.tenantId) || null
      }
    },
    services: {
      ta: {
        requireApplication: async () => target,
        humanInterviewMailProps: async ({ candidateName, jobName }) => ({ themeColor: '#000', companyName: 'Acme', logoUrl: 'https://hr.test/api/v1/static/file-id/l1', candidateName, jobName, location: '待定' })
      }
    }
  });
  await fastify.register(taOfferService, { name: 'ta' });
  const printed = [];
  global.fetch = async (url, { body, signal }) => {
    signal.throwIfAborted();
    printed.push(JSON.parse(body).content);
    return new Response(pdf, { status: 200 });
  };
  return { taOffer: fastify.ta.services.taOffer, files, sent, printed };
};

test('.live round trip keeps the subject and body', () => {
  assert.deepEqual(parseOfferLive(buildOfferLive(template)), template);
});

test('other files, other .live packages and unknown variables are rejected', () => {
  assert.throws(() => parseOfferLive(Buffer.from('nope')), /不是有效的/);
  const zip = new AdmZip();
  zip.addFile('manifest.json', Buffer.from(JSON.stringify({ name: 'HelloCard', props: { defaults: { title: 'x' } } })));
  assert.throws(() => parseOfferLive(zip.toBuffer()), /不是 Offer 模版/);
  assert.throws(() => parseOfferLive(buildOfferLive(Object.assign({}, template, { html: '<p>{{ bonus }}</p>' }))), /不支持的变量：bonus/);
});

test('an offer is mailed with the same content attached as a pdf', async () => {
  const { taOffer, files, sent, printed } = await setup();
  await taOffer.create(Object.assign({ tenantId: 't' }, template));
  assert.equal(parseOfferLive(files.f1).html, template.html);
  await taOffer.runTask(taskOf());
  assert.match(printed[0], /您好，张三/);
  assert.equal(sent[0].name, 'a@b.c');
  assert.equal(sent[0].props.candidateName, '张三');
  assert.equal(sent[0].options.attachments[0].filename, 'Offer-张三.pdf');
  assert.equal(sent[0].options.attachments[0].content.toString(), '%PDF-1.4');
});

test('nothing is mailed without an address, a template of the tenant or a pdf', async () => {
  const { taOffer, sent } = await setup({ pdf: '<html>' });
  await taOffer.create(Object.assign({ tenantId: 't' }, template));
  await assert.rejects(() => taOffer.requireSendable({ tenantId: 't', application: { taCandidate: { name: '张三' } }, templateId: '1' }), /没有收件邮箱/);
  await assert.rejects(() => taOffer.requireSendable({ tenantId: 'x', application, templateId: '1' }), /模版不存在/);
  await assert.rejects(() => taOffer.runTask(taskOf()), /PDF 生成失败/);
  assert.equal(sent.length, 0);
});

test('an offer can go to another address', async () => {
  const { taOffer, sent } = await setup();
  await taOffer.create(Object.assign({ tenantId: 't' }, template));
  const input = { tenantId: 't', applicationId: '5', templateId: '1' };
  await assert.rejects(() => taOffer.requireSendable({ tenantId: 't', application, templateId: '1', email: 'a@b.c,d@e.f' }), /格式不正确/);
  await taOffer.runTask(taskOf({ input: Object.assign({ email: 'other@b.c' }, input) }));
  assert.equal(sent[0].name, 'other@b.c');
});

test('fields used by the template must be filled in, and show as placeholders in the preview until then', async () => {
  const { taOffer, sent } = await setup();
  await taOffer.create(Object.assign({ tenantId: 't' }, template, { html: '<p>入职 {{ startDate }} {{ salary }}</p>' }));
  const input = { tenantId: 't', applicationId: '5', templateId: '1' };
  const draft = await taOffer.preview({ tenantId: 't', id: '1', applicationId: '5', values: { startDate: '2027-03-01' } });
  assert.deepEqual(draft.fields, ['startDate', 'salary']);
  assert.equal(draft.html, '<p>入职 2027年3月1日 【转正薪酬】</p>');
  await assert.rejects(() => taOffer.runTask(taskOf({ input: Object.assign({ values: { startDate: '2027-03-01', salary: ' ' } }, input) })), /请填写：转正薪酬/);
  assert.equal(sent.length, 0);
  await taOffer.runTask(taskOf({ input: Object.assign({ values: { startDate: '2027-03-01', salary: '25,000 元/月' } }, input) }));
  assert.deepEqual([sent[0].props.startDate, sent[0].props.salary], ['2027年3月1日', '25,000 元/月']);
});

test('the company logo is a permanent file-id link', async () => {
  const fastify = Fastify();
  let logo;
  fastify.decorate('config', { ORIGIN: 'https://hr.test/' });
  fastify.decorate('tenant', { services: { tenant: { detail: async () => ({ name: 'Acme', logo }) } } });
  fastify.decorate('ta', { models: {}, services: {} });
  await fastify.register(taService, { name: 'ta' });
  const linkOf = async value => {
    logo = value;
    return (await fastify.ta.services.ta.humanInterviewMailProps({ tenantId: 't' })).logoUrl;
  };
  const link = 'https://hr.test/api/v1/static/file-id/l1';
  assert.equal(await linkOf('l1'), link);
  assert.equal(await linkOf('l1?originName=logo.png'), link);
  assert.equal(await linkOf('https://old.test/api/v1/static/file-id/l1?x=1'), link);
  assert.equal(await linkOf('https://bucket.oss.test/l1.png?Expires=1&Signature=x'), '');
  assert.equal(await linkOf(null), '');
});

const defaultTemplates = () => {
  const dir = path.resolve(__dirname, '../../../public/offer-templates');
  return ['zh-CN', 'en-US'].map(language => {
    const files = JSON.parse(fs.readFileSync(path.join(dir, language, 'index.json'), 'utf8'));
    assert.deepEqual(
      files.slice().sort(),
      fs
        .readdirSync(path.join(dir, language))
        .filter(name => name.endsWith('.live'))
        .sort()
    );
    return { language, templates: files.map(name => parseOfferLive(fs.readFileSync(path.join(dir, language, name)))) };
  });
};

test('every default template in public can be uploaded as is', () => {
  defaultTemplates().forEach(({ templates }) => {
    assert.ok(templates.length);
    templates.forEach(({ name }) => assert.ok(name));
  });
});

test('default templates show the logo only when the company has one', () => {
  defaultTemplates()
    .flatMap(({ templates }) => templates)
    .forEach(({ html }) => {
      assert.match(renderTemplate(html, { logoUrl: 'https://hr.test/api/v1/static/file-id/l1' }), /<img src="https:\/\/hr\.test\/api\/v1\/static\/file-id\/l1"/);
      assert.doesNotMatch(renderTemplate(html, {}), /<img/);
    });
});

test('dates follow the language of the template', async () => {
  const [, english] = defaultTemplates();
  const { taOffer } = await setup();
  await taOffer.create(Object.assign({ tenantId: 't' }, english.templates[0]));
  const { html } = await taOffer.preview({ tenantId: 't', id: '1', applicationId: '5', values: { startDate: '2027-03-01' } });
  assert.match(html, /March 1, 2027/);
});

test('nothing is mailed after five minutes or once the task was canceled', async () => {
  const { taOffer, sent } = await setup();
  await taOffer.create(Object.assign({ tenantId: 't' }, template));
  const expired = taskOf({ startedAt: new Date(Date.now() - 5 * 60 * 1000) });
  await assert.rejects(async () => {
    global.fetch = async (url, { signal }) => new Promise((resolve, reject) => (signal.aborted ? reject(signal.reason) : signal.addEventListener('abort', () => reject(signal.reason))));
    const keepAlive = setTimeout(() => {}, 1000);
    await taOffer.runTask(expired).finally(() => clearTimeout(keepAlive));
  }, /超过 5 分钟/);
  global.fetch = async () => new Response('%PDF-1.4');
  await assert.rejects(() => taOffer.runTask(taskOf({ status: 'canceled' })), /任务已结束/);
  assert.equal(sent.length, 0);
});

test('a .live file over 50MB is rejected', async () => {
  const { taOffer, files } = await setup();
  files.big = Buffer.alloc(50 * 1024 * 1024 + 1);
  await assert.rejects(() => taOffer.upload({ tenantId: 't', fileId: 'big', filename: 'big.live' }), /不能超过 50MB/);
});

test('a failed mail is reported', async () => {
  const { taOffer } = await setup({ status: 1 });
  await taOffer.create(Object.assign({ tenantId: 't' }, template));
  await assert.rejects(() => taOffer.runTask(taskOf()), /发送失败/);
});

test('sending runs as a task and its result is written back to the application', async () => {
  const target = Object.assign({}, application, { tenantId: 't', stage: 'interview', offerStatus: '', taJob: { name: '工程师', pipelineConfig: {} } });
  target.update = async patch => Object.assign(target, patch);
  const created = [];
  const logs = [];
  const fastify = Fastify();
  fastify.decorate('task', {
    models: { task: { findOne: async () => ({ error: 'Error: Offer 邮件发送失败\n    at x' }) } },
    services: {
      create: async data => {
        created.push(data);
        return Object.assign({ id: 'k1' }, data);
      },
      claimTask: async () => null
    }
  });
  fastify.decorate('fileManager', { services: { getFileStream: async () => Readable.from([buildOfferLive(template)]) } });
  const none = { findAll: async () => [] };
  fastify.decorate('ta', {
    models: {
      taOfferTemplate: { findOne: async () => ({ id: '1' }) },
      taApplication: {
        findOne: async () => target,
        update: async (patch, { where }) => {
          const matched = where.offerStatus === undefined || (typeof where.offerStatus === 'string' ? target.offerStatus === where.offerStatus : target.offerStatus !== 'sending');
          if (matched) Object.assign(target, patch);
          return [matched ? 1 : 0];
        }
      },
      taStageLog: { findAll: async () => [], create: async data => logs.push(data) },
      taNote: none,
      taInvite: none,
      taInterview: none
    },
    services: {}
  });
  await fastify.register(taService, { name: 'ta' });
  await fastify.register(taOfferService, { name: 'ta' });
  const { ta } = fastify.ta.services;
  const send = () => ta.sendOffer({ tenantId: 't', id: '5', templateId: '1', actor: 'HR' });

  await send();
  assert.deepEqual([target.offerStatus, target.stage], ['sending', 'interview']);
  assert.deepEqual([created[0].type, created[0].timeout], ['TaOfferSend', 5 * 60 * 1000]);
  await assert.rejects(send, /正在发送/);
  assert.equal(created.length, 1);

  await ta.onOfferFailed({ task: created[0] });
  assert.deepEqual([target.offerStatus, target.stage], ['failed', 'interview']);
  assert.equal((await ta.applicationDetail({ tenantId: 't', id: '5' })).offerError, 'Offer 邮件发送失败');

  await send();
  await ta.onOfferSent({ task: created[1] });
  assert.deepEqual([target.offerStatus, target.stage, logs[0].actor], ['sent', 'offer', 'HR']);
});
