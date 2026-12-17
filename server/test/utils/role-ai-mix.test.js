const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyAiExposure, countRoleAiMix, deriveAiMixPercents } = require('../../libs/utils/role-ai-mix');

test('classifyAiExposure 与详情 buildRoleAiMix 映射一致', () => {
  assert.equal(classifyAiExposure('high'), 'automated');
  assert.equal(classifyAiExposure('medium'), 'augmented');
  assert.equal(classifyAiExposure('low'), 'humanLed');
  assert.equal(classifyAiExposure(undefined), null);
  assert.equal(classifyAiExposure(''), null);
  assert.equal(classifyAiExposure('unknown'), null);
});

test('countRoleAiMix 缺省不计 medium，计入 unassessed', () => {
  const counted = countRoleAiMix([{ aiExposure: 'high' }, { aiExposure: 'medium' }, { aiExposure: 'low' }, { name: 'no-level' }, { aiExposure: 'weird' }]);
  assert.deepEqual(
    {
      automated: counted.automated,
      augmented: counted.augmented,
      humanLed: counted.humanLed,
      unassessed: counted.unassessed,
      assessed: counted.assessed,
      total: counted.total
    },
    { automated: 1, augmented: 1, humanLed: 1, unassessed: 2, assessed: 3, total: 5 }
  );
});

test('deriveAiMixPercents 分母仅为已评估，与详情 percent 一致', () => {
  // 2 high + 1 medium + 1 missing → assessed 3 → 66.7 / 33.3 / 0
  const mix = deriveAiMixPercents([{ aiExposure: 'high' }, { aiExposure: 'high' }, { aiExposure: 'medium' }, {}]);
  assert.deepEqual(mix, { automated: 66.7, augmented: 33.3, humanLed: 0, total: 3 });
  assert.equal(deriveAiMixPercents([{ name: 'x' }]), null);
  assert.equal(deriveAiMixPercents([]), null);
});
