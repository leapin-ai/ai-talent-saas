const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeName,
  normalizeEmail,
  normalizePhone,
  hasContact,
  matchEmployeeToTenantUser
} = require('../../libs/utils/employee-user-match');

test('normalizeName collapses whitespace', () => {
  assert.equal(normalizeName(' 张  三 '), '张 三');
});

test('normalizeEmail lowercases', () => {
  assert.equal(normalizeEmail('A@B.COM'), 'a@b.com');
});

test('normalizePhone aligns +86 form', () => {
  assert.equal(normalizePhone('13800138000'), '+86 13800138000');
  assert.equal(normalizePhone('+86 138-0013-8000'), '+86 13800138000');
});

test('match requires name and contact', () => {
  const user = { name: '张三', email: 'a@b.com', phone: '' };
  assert.equal(matchEmployeeToTenantUser({ name: '张三', email: 'a@b.com' }, user), true);
  assert.equal(matchEmployeeToTenantUser({ name: '李四', email: 'a@b.com' }, user), false);
  assert.equal(matchEmployeeToTenantUser({ name: '张三', email: 'x@y.com' }, user), false);
});

test('match allows nameEn vs user name', () => {
  const user = { name: 'San Zhang', phone: '13800138000' };
  assert.equal(matchEmployeeToTenantUser({ name: '张三', nameEn: 'San Zhang', phone: '13800138000' }, user), true);
});

test('no contact cannot match', () => {
  assert.equal(hasContact({ email: '', phone: '' }), false);
  assert.equal(matchEmployeeToTenantUser({ name: '张三', email: 'a@b.com' }, { name: '张三' }), false);
});
