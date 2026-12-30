import { createWithRemoteLoader } from '@kne/remote-loader';
import { UserOutlined, UserSwitchOutlined, LogoutOutlined } from '@ant-design/icons';
import TenantProfile from '../TenantProfile';
import SystemLayout from '@kne/system-layout';
import { Outlet } from 'react-router-dom';
import '@kne/system-layout/dist/index.css';
import TenantThemeProvider from '../../commons/TenantThemeProvider';
import { resolveTenantThemeColor } from '../../commons/themeColor';
import { withPublicUrl } from '../../commons/publicUrl';
import { getOidcClient } from '../../commons/oidcClient';
import { layoutAvatar, layoutLogo } from '../../commons/layoutMedia';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import withLocale from '../../withLocale';

const Layout = createWithRemoteLoader({
  modules: ['components-admin:Tenant@Authenticate', 'components-core:Permissions', 'components-core:Global@SetGlobal', 'components-core:Global@usePreset', 'components-core:Image']
})(
  withLocale(({ remoteModules, baseUrl, children }) => {
    const [Authenticate, Permissions, SetGlobal, usePreset, Image] = remoteModules;
    const { formatMessage } = useIntl();
    const { apis } = usePreset();
    const { data: availableTenants } = useFetch(apis.tenant?.availableList ? Object.assign({}, apis.tenant.availableList) : { auto: false });
    const canSwitchTenant = (availableTenants?.list || []).length > 1;
    const logout = () => getOidcClient().logout();
    return (
      <Authenticate>
        {({ global }) => {
          const { tenantUserInfo, tenant } = global;
          const themeColor = resolveTenantThemeColor({ tenant, tenantUserInfo });
          return (
            <TenantThemeProvider themeColor={themeColor} SetGlobal={SetGlobal}>
              <Permissions request={['tenant-portal']} type="error">
                <TenantProfile tenantUser={tenantUserInfo} reload={global.reload}>
                  {({ open, Trigger }) => (
                    <SystemLayout
                      background={'linear-gradient(180deg, #E8DCDF, #E1D1E3, #DED7EF, #D5E0F1)'}
                      logo={layoutLogo(Image, tenant?.logo)}
                      userInfo={{
                        ...tenantUserInfo,
                        avatar: layoutAvatar(Image, tenantUserInfo?.avatar, { gender: tenantUserInfo?.gender })
                      }}
                      menuHeader={({ menuOpen, userCard }) => <Trigger menuOpen={menuOpen}>{userCard}</Trigger>}
                      menu={{
                        base: baseUrl,
                        items: [
                          {
                            group: 'account',
                            groupLabel: formatMessage({ id: 'app.menuAccount' }),
                            label: formatMessage({ id: 'app.menuProfile' }),
                            icon: <UserOutlined />,
                            onClick: open
                          },
                          canSwitchTenant
                            ? {
                                group: 'account',
                                groupLabel: formatMessage({ id: 'app.menuAccount' }),
                                label: formatMessage({ id: 'app.menuSwitchTenant' }),
                                icon: <UserSwitchOutlined />,
                                onClick: () => {
                                  window.location.href = withPublicUrl('/login-tenant');
                                }
                              }
                            : null,
                          {
                            group: 'account',
                            groupLabel: formatMessage({ id: 'app.menuAccount' }),
                            label: formatMessage({ id: 'app.menuLogout' }),
                            icon: <LogoutOutlined />,
                            onClick: logout
                          }
                        ].filter(Boolean)
                      }}
                    >
                      {children || <Outlet />}
                    </SystemLayout>
                  )}
                </TenantProfile>
              </Permissions>
            </TenantThemeProvider>
          );
        }}
      </Authenticate>
    );
  })
);

export default Layout;
