const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderTemplate, validateTemplateHtml } = require('@kne/message-template');

const templateOf = fileName => {
  const raw = fs.readFileSync(path.join(__dirname, '../../messageTemplate', fileName), 'utf8');
  const htmlMatch = raw.match(/<!-- html -->\s*([\s\S]*?)(?:<!-- signature -->|$)/);
  const textMatch = raw.match(/<!-- text -->\s*([\s\S]*)$/);
  return {
    html: (htmlMatch?.[1] || '').trim(),
    text: (textMatch?.[1] || '').trim()
  };
};

const assertFlowupShell = html => {
  assert.match(html, /background-color:#f4f6fb/);
  assert.match(html, /max-width:600px/);
  assert.match(html, /background-color:\{\{\s*themeColor\s*\}\}/);
  assert.doesNotMatch(html, /linear-gradient/);
  assert.doesNotMatch(html, /<style>/);
  assert.doesNotMatch(html, /class="header"/);
  assert.doesNotMatch(html, /mail-outer/);
};

test('分享报告 liquid：for 循环与转义', () => {
  const props = {
    companyName: '公司',
    subject: '公司 岗位洞察报告分享',
    themeColor: '#111111',
    expiresText: '2026-12-31',
    items: [
      { name: 'abc', url: 'https://x.test/a', department: 'D' },
      { name: 'def', url: 'https://x.test/b' }
    ]
  };
  const { text, html } = templateOf('SHAREPOSITIONREPORT[zh-CN]_0_分享岗位洞察报告.liquid');
  assert.equal(validateTemplateHtml(html).ok, true);
  assertFlowupShell(html);
  assert.match(renderTemplate(text, props, { type: 'text' }), /abc（D）\n查看报告：https:\/\/x\.test\/a\n/);
  assert.match(renderTemplate(text, props, { type: 'text' }), /以下 2 个岗位/);

  const unsafe = {
    themeColor: '#111111',
    expiresText: 't',
    items: [{ name: '<img src=x onerror=1>', department: 'a&b', url: 'https://x.test/?a=1&b="2"' }]
  };
  const out = renderTemplate(html, unsafe, { type: 'html' });
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(out.includes('a&amp;b'));
});

test('租户邀请 liquid：companyName/tenantName 回退', () => {
  const raw = fs.readFileSync(path.join(__dirname, '../../messageTemplate/INVITETENANT[zh-CN]_1_邀请加入租户.liquid'), 'utf8');
  assert.equal(validateTemplateHtml(raw).ok, true);
  assert.match(renderTemplate(raw, { username: 'U', companyName: 'C', inviteUrl: 'http://x' }, { type: 'text' }), /【C】/);
  assert.match(renderTemplate(raw, { username: 'U', tenantName: 'T', inviteUrl: 'http://x' }, { type: 'text' }), /【T】/);
});

test('租户邀请 HTML：flowup 外壳 + themeColor', () => {
  const { html } = templateOf('INVITETENANT[en-US]_0_邀请加入租户.liquid');
  assert.equal(validateTemplateHtml(html).ok, true);
  assertFlowupShell(html);
  const withColor = renderTemplate(html, { username: 'A', companyName: 'C', inviteUrl: 'https://x', themeColor: '#123456' });
  assert.match(withColor, /background-color:#123456/);
  const without = renderTemplate(html, { username: 'A', companyName: 'C', inviteUrl: 'https://x', themeColor: '#4183F0' });
  assert.match(without, /background-color:#4183F0/);
});

test('确认邮件 HTML：for items + flowup 外壳', () => {
  const { html } = templateOf('READINESSCONFIRM[zh-CN]_0_确认岗位就绪度问卷.liquid');
  assert.equal(validateTemplateHtml(html).ok, true);
  assertFlowupShell(html);
  const out = renderTemplate(html, {
    themeColor: '#4183F0',
    kind: 'staff',
    companyName: 'Acme',
    expiresText: 't',
    sharedConfirmUrl: 'https://x',
    items: [{ name: '角色A' }, { name: '角色B' }]
  });
  assert.match(out, /角色A/);
  assert.match(out, /角色B/);
  assert.match(out, /审阅并确认/);
});
