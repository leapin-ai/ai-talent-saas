import { useEffect } from 'react';
import RemoteLoader, { createWithRemoteLoader } from '@kne/remote-loader';
import AppChildrenRouter from '@kne/app-children-router';
import TenantAdmin from '@components/TenantAdmin';
import SuperAdminGate from '@components/Admin/SuperAdminGate';
import CompleteProfile from '@components/TenantAdmin/CompleteProfile';
import RootHomeRedirect from '@components/TenantAdmin/RootHomeRedirect';
import TenantPortal from '@components/TenantPortal';
import UserSystemLayout from '@components/UserSystemLayout';
import PublicSystemLayout from '@components/PublicSystemLayout';
import ShareReport from '@components/ShareReport';
import { PublicApply, PublicInterviewFeedback } from '@components/TalentAcquisition';
import ReadinessConfirm from '@components/ReadinessConfirm';
import { Page } from '@kne/system-layout';
import { getManualTaskAction } from '@components/DefaultManualCompleteTask';
import withLocale from './withLocale';
import { useIntl } from '@kne/react-intl';
import { getOidcClient } from './commons/oidcClient';
import BindAppMessage from './commons/BindAppMessage';
import './index.scss';

const Protected = ({ children }) => <RemoteLoader module="components-admin:Oidc@OidcAuthenticate">{children}</RemoteLoader>;

/**
 * 远程组件内置退出（useLogout）会跳到 /account/login，通常转为 OIDC logout。
 * 邀请加入租户：注册完成后会带着 referer/invite 落到本页，应发起 OIDC login 并回跳 join-tenant，
 * 不能 logout（pathname=/account/login 时会清掉 post-logout returnTo，登录后落到首页 →「暂无可用的租户身份」）。
 */
const AccountLoginRedirect = () => {
  useEffect(() => {
    const client = getOidcClient();
    const params = new URLSearchParams(window.location.search);
    const referer = params.get('referer');
    const invite = params.get('invite');
    const scene = params.get('scene');
    const language = params.get('language');

    const resolveJoinReturnTo = () => {
      if (referer) {
        try {
          const decoded = decodeURIComponent(referer);
          if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
            const url = new URL(decoded);
            return `${url.pathname}${url.search}${url.hash}`;
          }
          if (decoded.startsWith('/')) {
            return decoded;
          }
        } catch (e) {
          // ignore malformed referer
        }
      }
      if (invite || scene === 'join') {
        const next = new URLSearchParams();
        if (invite) {
          next.set('invite', invite);
        }
        if (language) {
          next.set('language', language);
        }
        const search = next.toString();
        return `/join-tenant${search ? `?${search}` : ''}`;
      }
      return null;
    };

    const returnTo = resolveJoinReturnTo();
    if (returnTo && returnTo.includes('/join-tenant')) {
      sessionStorage.removeItem('kne-oidc:post-logout-returnTo');
      client.login({ returnTo });
      return;
    }
    client.logout();
  }, []);
  return null;
};

const AppContent = withLocale(({ baseUrl, appManagerEnabled, AfterUserLoginLayout, AdminLayout }) => {
  const { formatMessage } = useIntl();
  return (
    <AppChildrenRouter
      errorPage
      notFoundPage
      baseUrl={baseUrl}
      list={[
        {
          index: true,
          element: (
            <Protected>
              <RootHomeRedirect baseUrl={baseUrl} />
            </Protected>
          )
        },
        {
          path: 'oidc-interaction',
          title: 'Login',
          element: <RemoteLoader module="components-admin:Oidc@Interaction" systemName="LeapIn Talent SaaS" registerUrl={`${baseUrl}/account/register`} forgetUrl={`${baseUrl}/account/forget`} />
        },
        {
          path: 'oidc-callback',
          title: 'Login',
          element: <RemoteLoader module="components-admin:Oidc@Callback" systemName="LeapIn Talent SaaS" />
        },
        {
          path: 'account/login',
          title: 'Login',
          element: <AccountLoginRedirect />
        },
        {
          path: 'account/*',
          title: 'Account',
          element: <RemoteLoader module="components-admin:Account" baseUrl={baseUrl + '/account'} systemName="LeapIn Talent SaaS" />
        },
        {
          path: 'admin/initAdmin',
          title: 'Init Admin',
          element: (
            <Protected>
              <AppChildrenRouter
                element={<AfterUserLoginLayout />}
                list={[
                  {
                    index: true,
                    element: <RemoteLoader module="components-admin:Admin@InitAdmin" />
                  }
                ]}
              />
            </Protected>
          )
        },
        {
          path: 'admin/*',
          title: 'Admin',
          element: (
            <Protected>
              <SuperAdminGate tenantHome={`${baseUrl}/tenant`.replace(/\/{2,}/g, '/') || '/tenant'}>
                <AdminLayout
                  baseUrl={`${baseUrl}/admin`}
                  defaultTitle="AI Talent SaaS"
                  indexPath="tenant"
                  mcpServerName="ai-talent-saas"
                  navigation={{
                    list: [
                      {
                        key: 'task',
                        title: formatMessage({ id: 'app.TaskManagement' }),
                        path: `${baseUrl}/admin/task`
                      },
                      {
                        key: 'tenant',
                        title: formatMessage({ id: 'app.TenantManagement' }),
                        path: `${baseUrl}/admin/tenant`
                      }
                    ]
                  }}
                  list={[
                    {
                      path: 'tenant/*',
                      title: formatMessage({ id: 'app.TenantManagement' }),
                      element: <RemoteLoader module="components-admin:TenantAdmin" baseUrl={`${baseUrl}/admin`} />
                    },
                    {
                      path: 'task/*',
                      element: <RemoteLoader module="components-admin:Task" baseUrl={`${baseUrl}/admin`} getManualTaskAction={getManualTaskAction} />
                    }
                  ]}
                />
              </SuperAdminGate>
            </Protected>
          )
        },
        {
          path: 'collect-profile',
          title: 'Collect Profile',
          element: (
            <PublicSystemLayout>
              <CompleteProfile />
            </PublicSystemLayout>
          )
        },
        {
          path: 'share-report',
          title: 'Share Report',
          element: <ShareReport />
        },
        {
          path: 'ta-apply',
          title: 'Apply',
          element: (
            <PublicSystemLayout>
              <PublicApply />
            </PublicSystemLayout>
          )
        },
        {
          path: 'ta-interview-feedback',
          title: 'Interview Feedback',
          element: <PublicInterviewFeedback />
        },
        {
          path: 'readiness-confirm',
          title: 'Confirm Survey',
          element: <ReadinessConfirm />
        },
        {
          path: 'tenant/*',
          element: (
            <Protected>
              <TenantAdmin baseUrl={`${baseUrl}/tenant`} />
            </Protected>
          )
        },
        {
          path: '*',
          element: (
            <Protected>
              <AppChildrenRouter
                baseUrl={baseUrl}
                list={[
                  appManagerEnabled && {
                    path: 'apps',
                    title: formatMessage({ id: 'app.AppCenter' }),
                    element: (
                      <UserSystemLayout>
                        <RemoteLoader module="components-app-manager:Center" bordered={false} />
                      </UserSystemLayout>
                    )
                  },
                  {
                    path: 'join-tenant',
                    title: 'Join Tenant',
                    element: (
                      <UserSystemLayout>
                        <RemoteLoader module="components-admin:Tenant@JoinInvitation" tenantPath={`${baseUrl}/tenant`} embedded>
                          {({ children }) => (
                            <Page title={formatMessage({ id: 'app.JoinTenant' })} toolbar={false}>
                              {children}
                            </Page>
                          )}
                        </RemoteLoader>
                      </UserSystemLayout>
                    )
                  },
                  {
                    path: 'login-tenant',
                    title: 'Login Tenant',
                    element: (
                      <UserSystemLayout>
                        <RemoteLoader module="components-admin:Tenant@LoginTenant" tenantPath={`${baseUrl}/tenant`} embedded>
                          {({ children }) => <Page>{children}</Page>}
                        </RemoteLoader>
                      </UserSystemLayout>
                    )
                  },
                  {
                    path: '*',
                    element: <TenantPortal baseUrl={baseUrl} />
                  }
                ].filter(Boolean)}
              />
            </Protected>
          )
        }
      ]}
    />
  );
});

const App = createWithRemoteLoader({
  modules: ['components-core:Global', 'components-admin:Authenticate@AfterUserLoginLayout', 'components-admin:Admin@AdminLayout']
})(({ remoteModules, globalPreset }) => {
  const [Global, AfterUserLoginLayout, AdminLayout] = remoteModules;
  const baseUrl = '';
  return (
    <Global preset={globalPreset} themeToken={globalPreset.themeToken}>
      <BindAppMessage />
      <AppContent baseUrl={baseUrl} appManagerEnabled={!!globalPreset.capabilities?.appManager} AfterUserLoginLayout={AfterUserLoginLayout} AdminLayout={AdminLayout} />
    </Global>
  );
});

export default App;
