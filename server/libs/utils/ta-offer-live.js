const AdmZip = require('adm-zip');
const { validateTemplateHtml } = require('@kne/message-template');

/** 发送时按候选人填写的内容，模版用到哪些就必须填哪些 */
const OFFER_FIELDS = {
  issueDate: { 'zh-CN': '签发日期', 'en-US': 'Issue date', date: true },
  department: { 'zh-CN': '部门', 'en-US': 'Department' },
  workLocation: { 'zh-CN': '工作地点', 'en-US': 'Work location' },
  startDate: { 'zh-CN': '入职日期', 'en-US': 'Start date', date: true },
  contractTerm: { 'zh-CN': '合同期限', 'en-US': 'Contract term' },
  probation: { 'zh-CN': '试用期', 'en-US': 'Probation period' },
  salary: { 'zh-CN': '转正薪酬', 'en-US': 'Salary' },
  probationSalary: { 'zh-CN': '试用期薪酬', 'en-US': 'Probation salary' },
  replyDeadline: { 'zh-CN': '确认截止日期', 'en-US': 'Reply deadline', date: true },
  contactName: { 'zh-CN': '联系人', 'en-US': 'Contact' },
  contactInfo: { 'zh-CN': '联系方式', 'en-US': 'Contact details' }
};

/** Offer 模版可用的变量：前五个自动填入，其余发送时填写 */
const OFFER_VARIABLES = ['candidateName', 'jobName', 'companyName', 'logoUrl', 'themeColor', ...Object.keys(OFFER_FIELDS)];

const variablesOf = ({ subject, html }) => [...new Set([...`${subject}${html}`.matchAll(/\{\{-?\s*([\w.]+)/g)].map(match => match[1]))];

/** 模版需要填写的项，按固定顺序 */
const offerFieldsOf = content => {
  const used = variablesOf(content);
  return Object.keys(OFFER_FIELDS).filter(name => used.includes(name));
};

const dateText = (value, language) => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  if (language === 'en-US') {
    return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
  }
  return `${year}年${month}月${day}日`;
};

/** 填写内容转成模版变量；missing 为没填的项，在预览里显示成【名称】 */
const offerValuesOf = ({ fields, values, language }) => {
  const missing = [];
  const props = {};
  fields.forEach(name => {
    const field = OFFER_FIELDS[name];
    const value = String(values?.[name] ?? '').trim();
    if (!value || (field.date && !/^\d{4}-\d{2}-\d{2}/.test(value))) {
      missing.push(field[language]);
      props[name] = `【${field[language]}】`;
      return;
    }
    props[name] = field.date ? dateText(value, language) : value;
  });
  return { props, missing };
};

const MANIFEST = 'manifest.json';

const fail = message => {
  throw Object.assign(new Error(message), { statusCode: 400 });
};

/** 不认识的变量发送时会变成空白，Offer 里不能出现，保存前就拦下 */
const checkOfferTemplate = ({ subject, html }) => {
  const content = { subject: String(subject || '').trim(), html: String(html || '').trim() };
  if (!content.subject || !content.html) {
    fail('Offer 模版缺少邮件主题或正文');
  }
  Object.values(content).forEach(text => {
    const checked = validateTemplateHtml(text);
    if (!checked.ok) {
      fail(checked.error || 'Offer 模版无法编译');
    }
  });
  const unknown = variablesOf(content).filter(name => !OFFER_VARIABLES.includes(name));
  if (unknown.length) {
    fail(`Offer 模版使用了不支持的变量：${unknown.join('、')}`);
  }
  return content;
};

/** 打成 .live 组件包：主题和正文放在组件参数默认值里，入口只负责展示，可在 .live 编辑器中继续修改 */
const buildOfferLive = ({ name, subject, html }) => {
  const stringProp = (title, value) => ({ type: 'string', title, default: value });
  const manifest = {
    specVersion: '1.0.0',
    name: 'OfferTemplate',
    displayName: name,
    version: '1.0.0',
    description: 'Offer 邮件模版',
    remotes: [],
    entry: 'src/index.jsx',
    scope: {},
    libs: [],
    dependencies: {},
    components: {},
    styles: [],
    styleDependencies: [],
    props: {
      schema: { type: 'object', properties: { subject: stringProp('邮件主题', subject), html: stringProp('邮件正文', html) } },
      defaults: { subject, html }
    }
  };
  const zip = new AdmZip();
  zip.addFile(MANIFEST, Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
  zip.addFile('src/index.jsx', Buffer.from('<div dangerouslySetInnerHTML={{ __html: props.html }} />\n', 'utf8'));
  return zip.toBuffer();
};

const parseOfferLive = buffer => {
  let manifest;
  try {
    manifest = JSON.parse(new AdmZip(buffer).getEntry(MANIFEST).getData().toString('utf8'));
  } catch (e) {
    fail('不是有效的 .live 文件');
  }
  const { defaults = {}, schema } = manifest?.props || {};
  const valueOf = key => defaults[key] ?? schema?.properties?.[key]?.default;
  if (typeof valueOf('html') !== 'string' || typeof valueOf('subject') !== 'string') {
    fail('该 .live 文件不是 Offer 模版：组件参数中需要包含邮件主题 subject 和正文 html');
  }
  return Object.assign({ name: String(manifest.displayName || '').trim() }, checkOfferTemplate({ subject: valueOf('subject'), html: valueOf('html') }));
};

module.exports = { offerFieldsOf, offerValuesOf, checkOfferTemplate, buildOfferLive, parseOfferLive };
