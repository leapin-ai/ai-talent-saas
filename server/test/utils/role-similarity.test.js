const test = require('node:test');
const assert = require('node:assert/strict');
const {
  mapTaskRow,
  mapTasks,
  resolveIdMode,
  chunk,
  buildPrimaryRequest,
  buildFollowupParams,
  summarizeEdges,
  stageOutputFromResult,
  canonicalizePair,
  flipTaskPairs,
  TARGETS_PER_REQUEST
} = require('../../libs/utils/role-similarity');

test('mapTaskRow 映射 positionTask 字段', () => {
  assert.deepEqual(mapTaskRow({ id: 'a1', title: '写代码', importanceNow: 4, activityGroup: 'A01' }), {
    task_id: 'a1',
    task: '写代码',
    importance_now: 4,
    activity_id: 'A01'
  });
  assert.equal(mapTaskRow({ id: 'x', title: '  ' }), null);
});

test('resolveIdMode：全 UUID 用 rolehub，否则 default', () => {
  const uuid = '550e8400-e29b-41d4-a716-446655440000';
  assert.equal(resolveIdMode([{ task_id: uuid }], [{ task_id: uuid }]), 'rolehub');
  assert.equal(resolveIdMode([{ task_id: 't1' }], [{ task_id: uuid }]), 'default');
});

test('无已发布目标或无源任务时跳过', () => {
  const skippedTargets = buildPrimaryRequest({
    language: 'zh-CN',
    source: { roleId: '1', roleName: 'A', tasks: [{ id: 't1', title: '任务', importanceNow: 3 }] },
    targets: []
  });
  assert.equal(skippedTargets.skip, true);
  assert.equal(skippedTargets.output.skipReason, 'no_published_targets');

  const skippedSource = buildPrimaryRequest({
    language: 'zh-CN',
    source: { roleId: '1', roleName: 'A', tasks: [] },
    targets: [{ roleId: '2', roleName: 'B', tasks: [{ id: 't2', title: '其它', importanceNow: 2 }] }]
  });
  assert.equal(skippedSource.skip, true);
  assert.equal(skippedSource.output.skipReason, 'source_has_no_tasks');
});

test('主请求截断到 50，余批进 remainingTargets，不再返回 reverseSources', () => {
  const targets = Array.from({ length: TARGETS_PER_REQUEST + 3 }, (_, i) => ({
    roleId: String(i + 2),
    roleName: `R${i}`,
    tasks: [{ id: `t${i}`, title: `任务${i}`, importanceNow: 2 }]
  }));
  const built = buildPrimaryRequest({
    language: 'en-US',
    source: { roleId: '1', roleName: 'Src', tasks: [{ id: 's1', title: '源任务', importanceNow: 4 }] },
    targets
  });
  assert.equal(built.skip, false);
  assert.equal(built.params.targets.length, TARGETS_PER_REQUEST);
  assert.equal(built.remainingTargets.length, 3);
  assert.equal(built.reverseSources, undefined);
  assert.equal(built.params.source.role_id, '1');
  assert.equal(built.params.language, 'en-US');
});

test('buildFollowupParams 余批仍可用', () => {
  const params = buildFollowupParams({
    language: 'zh-CN',
    source: { roleId: '2', roleName: 'B', tasks: [{ id: 'tb', title: 'B任务', importanceNow: 3 }] },
    targets: [{ roleId: '1', roleName: 'A', tasks: [{ id: 'ta', title: 'A任务', importanceNow: 4 }] }]
  });
  assert.equal(params.source.role_id, '2');
  assert.equal(params.targets.length, 1);
  assert.equal(params.targets[0].role_id, '1');
});

test('canonicalizePair：数值序 low < high，并标记 flipped', () => {
  assert.deepEqual(canonicalizePair('10', '2'), { positionIdLow: '2', positionIdHigh: '10', flipped: true });
  assert.deepEqual(canonicalizePair('2', '10'), { positionIdLow: '2', positionIdHigh: '10', flipped: false });
  assert.deepEqual(canonicalizePair('100', '100'), { positionIdLow: '100', positionIdHigh: '100', flipped: false });
});

test('flipTaskPairs 互换 source/target（含 camelCase）', () => {
  const flipped = flipTaskPairs([
    {
      source_task_id: 'a',
      target_task_id: 'b',
      source_task: '任务A',
      target_task: '任务B',
      overlap_rate: 60
    },
    {
      sourceTaskId: 'x',
      targetTaskId: 'y',
      sourceTask: 'X',
      targetTask: 'Y'
    }
  ]);
  assert.deepEqual(flipped[0], {
    source_task_id: 'b',
    target_task_id: 'a',
    source_task: '任务B',
    target_task: '任务A',
    overlap_rate: 60
  });
  assert.equal(flipped[1].source_task_id, 'y');
  assert.equal(flipped[1].target_task_id, 'x');
  assert.equal(flipped[1].source_task, 'Y');
  assert.equal(flipped[1].target_task, 'X');
  assert.equal(flipped[1].sourceTaskId, undefined);
  assert.equal(flipped[1].targetTaskId, undefined);
});

test('summarizeEdges / stageOutputFromResult', () => {
  const result = {
    language: 'zh-CN',
    source_role_id: '1',
    edges: [
      {
        target_role_id: '2',
        overlap_rate: 44,
        org_move_action: 'redesign',
        task_pairs: [{ source_task_id: 'a', target_task_id: 'b', overlap_rate: 60 }],
        suggested_org_move: { summary: '合并评估', openings: ['对齐交付物'] }
      }
    ]
  };
  const summary = summarizeEdges(result);
  assert.equal(summary.edges[0].overlapRate, 44);
  assert.equal(summary.edges[0].orgMoveAction, 'redesign');
  const output = stageOutputFromResult(result, {
    targetNames: { 2: '后端' },
    sourceRoleName: '前端',
    meta: { computedAt: '2026-01-01' }
  });
  assert.equal(output.source_role_name, '前端');
  assert.equal(output.edges[0].target_role_name, '后端');
  assert.equal(output.edges[0].task_pairs.length, 1);
  assert.equal(output.edgeCount, 1);
  assert.equal(output.computedAt, '2026-01-01');
});

test('chunk 分片', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(mapTasks([{ id: '1', title: 'a', importanceNow: 9 }])[0].importance_now, 5);
});
