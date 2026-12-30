const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const taService = require('../../libs/services/ta');

const setup = async () => {
  const note = {
    id: '1',
    tenantId: 't',
    content: 'old',
    update: async patch => Object.assign(note, patch),
    destroy: async () => {
      note.removed = true;
    }
  };
  const fastify = Fastify();
  fastify.decorate('ta', {
    models: { taNote: { findOne: async ({ where }) => (where.id === note.id && where.tenantId === note.tenantId ? note : null) } },
    services: {}
  });
  await fastify.register(taService, { name: 'ta' });
  return { ta: fastify.ta.services.ta, note };
};

test('a note can be edited and removed within its tenant', async () => {
  const { ta, note } = await setup();
  await ta.updateNote({ tenantId: 't', id: '1', content: 'new' });
  assert.equal(note.content, 'new');
  await ta.removeNote({ tenantId: 't', id: '1' });
  assert.equal(note.removed, true);
});

test('notes reject empty content and other tenants', async () => {
  const { ta, note } = await setup();
  await assert.rejects(() => ta.updateNote({ tenantId: 't', id: '1', content: '  ' }), /不能为空/);
  await assert.rejects(() => ta.updateNote({ tenantId: 'x', id: '1', content: 'new' }), /备注不存在/);
  await assert.rejects(() => ta.removeNote({ tenantId: 'x', id: '1' }), /备注不存在/);
  assert.equal(note.content, 'old');
  assert.equal(note.removed, undefined);
});
