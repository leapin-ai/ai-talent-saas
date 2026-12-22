'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const createFeedback = require('../../libs/services/workforce/feedback');

const plainRow = data => ({ ...data, get: () => data, toJSON: () => data });

const setup = ({ employee = { id: '1', tenantId: 't1', name: '林晓舟' }, position = { id: '9', tenantId: 't1', name: '品牌策划' } } = {}) => {
  const created = [];
  const models = {
    employee: { findByPk: async id => (employee && String(employee.id) === String(id) ? plainRow(employee) : null) },
    position: { findByPk: async id => (position && String(position.id) === String(id) ? plainRow(position) : null) },
    readinessFeedback: {
      create: async data => {
        const row = { id: 'f1', ...data };
        created.push(row);
        return plainRow(row);
      }
    }
  };
  const service = createFeedback({ models, Op: {}, fastify: {} });
  return { service, created };
};

const payload = { tenantId: 't1', id: 'u1' };

describe('reportReadinessFeedback', () => {
  it('记录员工、岗位、提交人与 options', async () => {
    const { service, created } = setup();
    const result = await service.reportReadinessFeedback(payload, { employeeId: '1', positionId: '9', type: 'skills_changes', comment: '  技能变化不准  ', options: { source: 'profile' } });
    assert.equal(created.length, 1);
    assert.deepEqual({ ...created[0] }, { id: 'f1', tenantId: 't1', employeeId: '1', positionId: '9', type: 'skills_changes', comment: '技能变化不准', reportedBy: 'u1', status: 'open', options: { source: 'profile' } });
    assert.equal(result.employeeName, '林晓舟');
    assert.equal(result.positionName, '品牌策划');
  });

  it('岗位不属于当前租户时不记录 positionId，options 非对象时落空对象', async () => {
    const { service, created } = setup({ position: { id: '9', tenantId: 'other' } });
    await service.reportReadinessFeedback(payload, { employeeId: '1', positionId: '9', type: 'action_plan', comment: 'ok', options: ['x'] });
    assert.equal(created[0].positionId, null);
    assert.deepEqual(created[0].options, {});
  });

  it('校验类型、内容、草稿与跨租户员工', async () => {
    const { service, created } = setup();
    await assert.rejects(service.reportReadinessFeedback(payload, { employeeId: '1', type: 'bad', comment: 'x' }), /反馈类型/);
    await assert.rejects(service.reportReadinessFeedback(payload, { employeeId: '1', type: 'action_plan', comment: '   ' }), /反馈内容/);
    await assert.rejects(service.reportReadinessFeedback(payload, { employeeId: 'draft-1', type: 'action_plan', comment: 'x' }), /草稿/);
    await assert.rejects(service.reportReadinessFeedback({ tenantId: 't2', id: 'u1' }, { employeeId: '1', type: 'action_plan', comment: 'x' }), /未找到员工/);
    assert.equal(created.length, 0);
  });
});
