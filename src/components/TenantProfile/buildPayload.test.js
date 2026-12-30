import { buildTenantSelfProfilePayload } from './buildPayload';

describe('buildTenantSelfProfilePayload', () => {
  const tenantUser = {
    id: 'tu-1',
    name: '林志鹏',
    email: 'zhipeng.lin@leapin.io',
    phone: '13800000000',
    description: '原描述',
    roles: ['role-1'],
    tenantOrgIds: ['org-1']
  };

  it('keeps name, email and phone and only takes avatar and description from the form', () => {
    expect(
      buildTenantSelfProfilePayload(tenantUser, {
        name: '被改掉的姓名',
        email: 'other@example.com',
        phone: '13900000000',
        avatar: 'file-9',
        description: '新描述'
      })
    ).toEqual({
      id: 'tu-1',
      name: '林志鹏',
      email: 'zhipeng.lin@leapin.io',
      phone: '13800000000',
      avatar: 'file-9',
      description: '新描述',
      roles: ['role-1'],
      tenantOrgIds: ['org-1']
    });
  });

  it('keeps the synced user description', () => {
    expect(
      buildTenantSelfProfilePayload(Object.assign({}, tenantUser, { synced: true }), {
        avatar: '',
        description: '不应写入'
      }).description
    ).toBe('原描述');
  });
});
