const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const loadLocaleDir = require('@kne/fastify-intl').loadLocaleDir;
const { formatProjectMessageSync, orgPrefix, normalizeMessageLanguage } = require('../../libs/utils/projectMessage');

test('libs/locale 同时装入项目词条和 tenant 覆盖包', () => {
  const locale = loadLocaleDir(path.resolve(__dirname, '../../libs/locale'));
  assert.equal(typeof locale['zh-CN']['readiness.questionnaire.manager'], 'string');
  assert.equal(typeof locale['en-US']['share.positionSubject'], 'string');
  assert.equal(locale.tenant['zh-CN']['permission.apps'], '应用中心');
  assert.equal(locale.tenant['en-US']['permission.apps'], 'App Center');
  assert.equal(locale['index'], undefined);
});

test('就绪度问卷主题与原先中英文文案一致', () => {
  const countSuffix = formatProjectMessageSync('zh-CN', 'readiness.questionnaire.countSuffix', { count: 2 });
  assert.equal(formatProjectMessageSync('zh-CN', 'readiness.questionnaire.manager', { orgPrefix: orgPrefix('示例公司'), countSuffix }), '示例公司 AI 时代岗位任务与影响评估（经理卷）（2 个岗位）');
  assert.equal(formatProjectMessageSync('en-US', 'readiness.questionnaire.employee', { orgPrefix: '', countSuffix: '' }), 'AI-era Role Task & Impact Assessment (Employee)');
});

test('分享报告主题按语言和数量输出', () => {
  assert.equal(normalizeMessageLanguage('ja-JP'), 'en-US');
  assert.equal(formatProjectMessageSync('zh-CN', 'share.positionSubject', { orgPrefix: orgPrefix('研发'), count: 1, roleWord: 'role' }), '研发 岗位洞察报告分享（1 个岗位）');
  assert.equal(formatProjectMessageSync('en-US', 'share.positionSubject', { orgPrefix: orgPrefix('R&D'), count: 2, roleWord: 'roles' }), 'R&D Role Insights Report (2 roles)');
});
