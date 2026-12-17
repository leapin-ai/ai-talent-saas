const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderTemplate, validateTemplateHtml } = require('@kne/message-template');
const { normalizeRecipients, groupItemsByEmail, classifyRuns } = require('../../libs/utils/readiness-send');

const templateOf = fileName => {
  const raw = fs.readFileSync(path.join(__dirname, '../../messageTemplate', fileName), 'utf8');
  const htmlMatch = raw.match(/<!-- html -->\s*([\s\S]*?)<!-- signature -->/);
  const textMatch = raw.match(/<!-- text -->\s*([\s\S]*)$/);
  return {
    html: (htmlMatch?.[1] || '').trim(),
    text: (textMatch?.[1] || '').trim()
  };
};

/** 与 shareReport.sendMail 内 firstChar 一致，单测自备 initial */
const withInitials = (props, isEn) => {
  const firstChar = (value, fallback, upper) => {
    const char = String(value || fallback).slice(0, 1);
    return upper ? char.toUpperCase() : char;
  };
  return Object.assign({}, props, {
    companyInitial: firstChar(props.companyName, '·', isEn),
    items: (props.items || []).map(item => Object.assign({}, item, { initial: firstChar(item.name, '-', isEn) }))
  });
};

test('收件人去重（忽略大小写）并分出无效邮箱', () => {
  const { valid, invalid } = normalizeRecipients([{ name: 'A', email: 'a@x.com' }, { name: 'A2', email: 'A@X.com ' }, { email: 'bad' }, { email: '' }, { email: 'b@x.com' }]);
  assert.deepEqual(valid, [
    { name: 'A', email: 'a@x.com', employeeId: null },
    { name: 'b@x.com', email: 'b@x.com', employeeId: null }
  ]);
  assert.deepEqual(invalid, [{ name: '', email: 'bad' }]);
  assert.equal(normalizeRecipients([{ email: 'c@x.com', employeeId: 7 }]).valid[0].employeeId, '7');
});

test('同一邮箱的多个 Role 聚合成一封邮件', () => {
  const groups = groupItemsByEmail([
    { email: 'a@x.com', name: 'A', runId: '1', roleName: '前端', url: 'u1' },
    { email: 'b@x.com', name: 'B', runId: '1', roleName: '前端', url: 'u2' },
    { email: 'A@x.com', name: 'A', runId: '2', roleName: '后端', url: 'u3' },
    { email: 'a@x.com', name: 'A', runId: '2', roleName: '后端', url: 'u3' }
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].items, [
    { runId: '1', name: '前端', url: 'u1' },
    { runId: '2', name: '后端', url: 'u3' }
  ]);
  assert.equal(groups[1].items.length, 1);
});

test('Role 之间独立：未确认的只被跳过，不拖累其它 Role', () => {
  const runs = [
    { id: '1', roleName: '前端', stage: 'manager_send' },
    { id: '2', roleName: '后端', stage: 'manager_confirm' },
    { id: '3', roleName: '测试', stage: 'manager_send' }
  ];
  const { eligible, skipped } = classifyRuns(runs, run => (run.stage === 'manager_send' ? '' : '尚未确认'));
  assert.deepEqual(
    eligible.map(run => run.id),
    ['1', '3']
  );
  assert.deepEqual(skipped, [{ runId: '2', roleName: '后端', reason: '尚未确认' }]);
});

test('READINESSQUESTIONNAIRE liquid：kind 与 for 卡片', () => {
  const props = withInitials(
    {
      companyName: '乐聘',
      kind: 'staff',
      recipientName: '张三',
      subject: '乐聘 AI 时代岗位任务与影响评估（员工卷）',
      themeColor: '#123456',
      themeTint: '#eef',
      themeBorder: '#ddd',
      items: [
        { name: '前端 <工程师>', url: 'http://i/invite?nl=abc' },
        { name: '后端', url: 'http://i/invite?nl=def' }
      ]
    },
    false
  );
  const { html, text } = templateOf('READINESSQUESTIONNAIRE[zh-CN]_0_岗位就绪度问卷.liquid');
  assert.equal(validateTemplateHtml(html).ok, true);
  const renderedHtml = renderTemplate(html, props, { type: 'html' });
  assert.match(renderedHtml, /开始确权评估/);
  assert.match(renderedHtml, /前端 &lt;工程师&gt;/);
  assert.match(renderedHtml, /#123456/);
  assert.match(renderTemplate(text, props, { type: 'text' }), /http:\/\/i\/invite\?nl=def/);
  const managerHtml = renderTemplate(html, Object.assign({}, props, { kind: 'manager' }), { type: 'html' });
  assert.match(managerHtml, /经理卷/);
  const en = withInitials(Object.assign({}, props, { kind: 'staff' }), true);
  const enHtml = templateOf('READINESSQUESTIONNAIRE[en-US]_0_岗位就绪度问卷.liquid').html;
  assert.match(renderTemplate(enHtml, en, { type: 'html' }), /Start assessment/);
});

test('READINESSREASSESS liquid：补充影响评估文案与 CTA', () => {
  const props = withInitials(
    {
      companyName: '诺维昂',
      recipientName: '张三',
      subject: '诺维昂 邀请您参与【前端工程师】补充影响评估',
      themeColor: '#123456',
      themeTint: '#eef',
      themeBorder: '#ddd',
      expiresText: '2026-12-31 23:59（UTC+8）',
      items: [{ name: '前端工程师', url: 'http://i/invite?nl=abc' }]
    },
    false
  );
  const { html, text } = templateOf('READINESSREASSESS[zh-CN]_0_补充影响评估.liquid');
  assert.equal(validateTemplateHtml(html).ok, true);
  const renderedHtml = renderTemplate(html, props, { type: 'html' });
  assert.match(renderedHtml, /开始评估/);
  assert.match(renderedHtml, /补充影响评估/);
  assert.match(renderedHtml, /不是对个人表现的评价或复核/);
  assert.match(renderedHtml, /前端工程师/);
  assert.match(renderedHtml, /#123456/);
  assert.match(renderTemplate(text, props, { type: 'text' }), /开始评估：http:\/\/i\/invite\?nl=abc/);
  const enHtml = templateOf('READINESSREASSESS[en-US]_0_补充影响评估.liquid').html;
  assert.match(renderTemplate(enHtml, withInitials(props, true), { type: 'html' }), /Start assessment/);
});

test('READINESSCONFIRM liquid：共用 CTA 与岗位列表', () => {
  const props = withInitials(
    {
      companyName: '乐聘',
      kind: 'staff',
      subject: '乐聘 请确认【员工端】岗位任务与 AI 影响评估问卷',
      themeColor: '#123456',
      themeTint: '#eef',
      themeBorder: '#ddd',
      items: [{ name: '前端工程师' }, { name: '后端工程师' }],
      sharedConfirmUrl: 'http://i/readiness-confirm?code=abc'
    },
    false
  );
  const { html, text } = templateOf('READINESSCONFIRM[zh-CN]_0_确认岗位就绪度问卷.liquid');
  assert.equal(validateTemplateHtml(html).ok, true);
  const renderedHtml = renderTemplate(html, props, { type: 'html' });
  assert.match(renderedHtml, /前端工程师/);
  assert.match(renderedHtml, /后端工程师/);
  assert.match(renderedHtml, /审阅并确认/);
  assert.match(renderedHtml, /#123456/);
  // CTA 按钮 href + 明文链接各一处
  assert.equal((renderedHtml.match(/readiness-confirm\?code=abc/g) || []).length, 2);
  assert.match(renderTemplate(text, props, { type: 'text' }), /审阅并确认：http:\/\/i\/readiness-confirm\?code=abc/);
  const single = withInitials(Object.assign({}, props, { kind: 'manager', items: [{ name: '销售经理' }] }), false);
  const singleHtml = renderTemplate(html, single, { type: 'html' });
  assert.match(singleHtml, /销售经理/);
  assert.match(singleHtml, /经理端/);
  const en = withInitials(props, true);
  const enHtml = templateOf('READINESSCONFIRM[en-US]_0_确认岗位就绪度问卷.liquid').html;
  assert.match(renderTemplate(enHtml, en, { type: 'html' }), /Review &amp; confirm/);
});
