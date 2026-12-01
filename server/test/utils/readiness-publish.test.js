const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildProjectName,
  normalizeDeadline,
  deadlineEndTime,
  parseOptions,
  buildQuestionnaireSchema,
  schemaToQuestionnaire,
  buildInterviewQuestions,
  digitalsOf,
  moduleInfo,
  countSchemaFields,
  collectSchemaFieldNames,
  isFormCreatorSchema
} = require('../../libs/utils/readiness-publish');

// 2026-11-20 10:00 UTC+8
const NOW = Date.parse('2026-11-20T02:00:00.000Z');

test('项目名：roleName-YYYY-MM-DD（UTC+8）-毫秒时间戳', () => {
  assert.equal(buildProjectName('前端工程师', NOW), `前端工程师-2026-11-20-${NOW}`);
  // UTC 已是 11-19 的 17 点，北京时间已经是 11-20 凌晨
  const late = Date.parse('2026-11-19T17:30:00.000Z');
  assert.equal(buildProjectName(' PM ', late), `PM-2026-11-20-${late}`);
});

test('截止日期：必填、格式正确、不能早于今天（UTC+8），当天可选', () => {
  assert.equal(normalizeDeadline('2026-11-20', NOW), '2026-11-20');
  assert.equal(normalizeDeadline('2026-12-01T08:00:00.000Z', NOW), '2026-12-01');
  assert.throws(() => normalizeDeadline('', NOW), /请填写问卷截止日期/);
  assert.throws(() => normalizeDeadline(undefined, NOW), /请填写问卷截止日期/);
  assert.throws(() => normalizeDeadline('2026-11-19', NOW), /不能早于今天/);
  assert.throws(() => normalizeDeadline('not-a-date', NOW), /格式不正确/);
});

test('项目结束时间：截止日期当天 23:59:59.999（UTC+8）', () => {
  assert.equal(deadlineEndTime('2026-11-20'), '2026-11-20T15:59:59.999Z');
});

test('选项解析：上游 [{ label: 文案, value: 字母 }]，展示为 "字母. 文案"，value 保持字母', () => {
  assert.deepEqual(
    parseOptions([
      { label: 'Without it, the role cannot fulfill its duties', value: 'A' },
      { label: 'This work is not done now', value: 'F' }
    ]),
    [
      { label: 'A. Without it, the role cannot fulfill its duties', value: 'A' },
      { label: 'F. This work is not done now', value: 'F' }
    ]
  );
  assert.deepEqual(parseOptions([{ label: '其他', value: 'g' }, { label: '', value: 'H' }, { value: 'I' }]), [{ label: 'G. 其他', value: 'G' }]);
  assert.deepEqual(parseOptions(undefined), []);
  assert.deepEqual(parseOptions('A. 旧格式字符串'), []);
});

test('问卷 schema：form-creator schema 发布时强制 showIndex；空值给空 blocks；旧题数组抛错', () => {
  const input = {
    title: '经理卷',
    actions: { showSubmit: true, submitText: '提交本卷' },
    blocks: [
      {
        id: 'steps-1',
        kind: 'steps',
        stepsStyle: 'focus',
        items: [
          {
            id: 'step_m1',
            title: '开始前：确认基本信息',
            list: [{ name: 'Q01', label: 'Q01. 题', type: 'RadioGroup', rule: 'REQ', props: { options: [{ label: 'A. 是', value: 'A' }] } }]
          }
        ]
      }
    ]
  };
  assert.deepEqual(buildQuestionnaireSchema({ questionnaire: input }), {
    title: '经理卷',
    actions: { showSubmit: true, submitText: '提交本卷' },
    blocks: [
      {
        id: 'steps-1',
        kind: 'steps',
        stepsStyle: 'focus',
        showIndex: true,
        items: [
          {
            id: 'step_m1',
            title: '开始前：确认基本信息',
            showIndex: true,
            blocks: [],
            list: [{ name: 'Q01', label: 'Q01. 题', type: 'RadioGroup', rule: 'REQ', props: { options: [{ label: 'A. 是', value: 'A' }] } }]
          }
        ]
      }
    ]
  });
  assert.deepEqual(buildQuestionnaireSchema({ questionnaire: null }), { blocks: [] });
  assert.throws(() => buildQuestionnaireSchema({ questionnaire: [{ no: 'Q01' }] }), /form-creator schema/);
  assert.equal(isFormCreatorSchema(input), true);
  assert.equal(isFormCreatorSchema([{ no: 'Q01' }]), false);
  assert.equal(countSchemaFields(input), 1);
  assert.deepEqual(collectSchemaFieldNames(input), ['Q01']);
});

test('访谈题：转成视频作答的数据采集题，评分设计与追问方向进入判定规则', () => {
  const list = buildInterviewQuestions({
    language: 'zh-CN',
    interview: [
      { no: 'I01', question: '请描述一天的工作', design: '了解任务构成', options: [{ label: '追问频率' }, { label: '追问工具' }] },
      { no: 'I02', question: '' }
    ]
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].no, 'I01');
  assert.deepEqual(list[0].body, {
    title: '请描述一天的工作',
    type: 'main',
    language: 'zh-CN',
    answerType: 'video',
    enableDataCollection: true,
    preparationTime: 0,
    answerMaxTime: 240,
    determinant: '了解任务构成\n\n追问方向：\n追问频率\n追问工具'
  });
});

test('访谈题：透传 prepare_seconds / answer_seconds 为 AI 面试准备与作答时长', () => {
  const list = buildInterviewQuestions({
    language: 'en-US',
    interview: [{ no: 'I01', question: 'Describe your day', prepare_seconds: 15, answer_seconds: 180 }]
  });
  assert.equal(list[0].body.preparationTime, 15);
  assert.equal(list[0].body.answerMaxTime, 180);
});

test('数字人：整理成 { id, name, language }，忽略没有 ID 的项', () => {
  const items = [{ digitalId: '1', digital: { id: '1', name: 'Emma', language: 'en-US' } }, { digital: { id: '2', name: '小智', language: 'zh-CN' } }, { digital: {} }];
  assert.deepEqual(digitalsOf(items), [
    { id: '1', name: 'Emma', language: 'en-US' },
    { id: '2', name: '小智', language: 'zh-CN' }
  ]);
  assert.deepEqual(digitalsOf(undefined), []);
});

test('上游内部分组码换成通俗标题，未收录的原样展示', () => {
  assert.deepEqual(moduleInfo('Trigger · Impact', 'zh-CN'), { title: '工作量变化', description: '与以前相比，这项工作对团队来说是变重了还是变轻了' });
  assert.equal(moduleInfo('trigger  ·  change', 'zh-CN').title, '做法变化（含 AI 影响）');
  assert.equal(moduleInfo('Confirm · task', 'en-US').title, 'Role duties');
  assert.deepEqual(moduleInfo('使用情况', 'zh-CN'), { title: '使用情况', description: '' });
  assert.deepEqual(moduleInfo(undefined, 'zh-CN'), { title: '', description: '' });
});

test('FormCreator schema 可回写为上游问卷题，并保留 module / show_if', () => {
  const originals = [
    {
      no: 'Q01',
      type: 'single',
      question: '是否相关',
      options: [
        { label: '是', value: 'A' },
        { label: '否', value: 'B' }
      ],
      module: 'Confirm · task'
    },
    {
      no: 'Q02',
      type: 'multiple',
      question: '变化',
      options: [
        { label: '更重', value: 'A' },
        { label: '更轻', value: 'B' }
      ],
      module: 'Trigger · Impact',
      show_if: { no: 'Q01', op: 'in', values: ['A'] }
    }
  ];
  const schema = {
    blocks: [
      {
        kind: 'formInfo',
        title: 'Confirm · task',
        list: [
          {
            type: 'RadioGroup',
            name: 'Q01',
            label: 'Q01. 是否相关',
            props: {
              options: [
                { label: 'A. 是', value: 'A' },
                { label: 'B. 否', value: 'B' }
              ]
            }
          }
        ]
      },
      {
        kind: 'formInfo',
        title: 'Trigger · Impact',
        list: [
          {
            type: 'CheckboxGroup',
            name: 'Q02',
            label: 'Q02. 变化',
            visibleWhen: { logic: 'and', conditions: [{ field: 'Q01', operator: 'in', value: ['A'] }] },
            props: {
              options: [
                { label: 'A. 更重', value: 'A' },
                { label: 'B. 更轻', value: 'B' }
              ]
            }
          }
        ]
      }
    ]
  };
  const restored = schemaToQuestionnaire(schema, { originals });
  assert.equal(restored.length, 2);
  assert.equal(restored[0].no, 'Q01');
  assert.equal(restored[0].type, 'single');
  assert.equal(restored[0].module, 'Confirm · task');
  assert.equal(restored[0].question, '是否相关');
  assert.deepEqual(restored[0].options, [
    { label: '是', value: 'A' },
    { label: '否', value: 'B' }
  ]);
  assert.equal(restored[1].type, 'multiple');
  assert.deepEqual(restored[1].show_if, { no: 'Q01', op: 'in', values: ['A'] });
});

test('schemaToQuestionnaire：not_in 条件从 neq 条件组还原', () => {
  const schema = {
    blocks: [
      {
        kind: 'formInfo',
        title: 'Other',
        list: [
          {
            type: 'RadioGroup',
            name: 'Q1',
            label: 'Q1. a',
            props: {
              options: [
                { label: 'A. x', value: 'A' },
                { label: 'B. y', value: 'B' }
              ]
            }
          },
          {
            type: 'TextArea',
            name: 'Q2',
            label: 'Q2. follow',
            visibleWhen: {
              logic: 'and',
              conditions: [
                { field: 'Q1', operator: 'neq', value: 'A' },
                { field: 'Q1', operator: 'neq', value: 'B' }
              ]
            },
            props: { rows: 3 }
          }
        ]
      }
    ]
  };
  const [first, second] = schemaToQuestionnaire(schema);
  assert.equal(first.type, 'single');
  assert.deepEqual(second.show_if, { no: 'Q1', op: 'not_in', values: ['A', 'B'] });
  assert.equal(second.type, 'text');
});
