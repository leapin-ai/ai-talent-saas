import { useCallback, useMemo, useRef } from 'react';
import { Flex } from 'antd';
import AppChildrenRouter from '@kne/app-children-router';
import Layout from './Layout';
import { Page } from '@kne/system-layout';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import RemoteLoader, { createWithRemoteLoader } from '@kne/remote-loader';
import TalentMarket from '@components/TalentMarket';
import TalentProfile from '@components/TalentProfile';
import PositionDetail from '@components/Position/Detail';
import Home from './Home';
import SubAppPage from './SubAppPage';
import TenantHomeRedirect from './TenantHomeRedirect';
import WorkforceOverview from '@components/WorkforceOverview';
import withLocale from './withLocale';
import { useIntl } from '@kne/react-intl';
import { TENANT_ADMIN_PERMISSIONS } from './constants';

const PositionTalentRedirect = ({ baseUrl }) => {
  const { employeeId } = useParams();
  return <Navigate to={employeeId ? `${baseUrl}/profile/${employeeId}` : `${baseUrl}/position`} replace />;
};

const TenantAdmin = createWithRemoteLoader({
  modules: ['components-admin:Tenant@Setting', 'components-core:Global@usePreset', 'components-admin:BizUnit@TablePageRender', 'components-core:File@PrintButton', 'components-core:Permissions']
})(
  withLocale(({ remoteModules, baseUrl }) => {
    const { formatMessage } = useIntl();
    const [Setting, usePreset, TablePageRender, PrintButton, Permissions] = remoteModules;
    const { apis, capabilities } = usePreset();
    const profileRef = useRef(null);
    const navigate = useNavigate();
    const settingUserApis = useMemo(
      () => ({
        positionList: apis.talentSaas.tenant.position.list,
        positionCreate: apis.talentSaas.tenant.position.create,
        list: apis.talentSaas.tenant.userList,
        sendOrgMessage: apis.talentSaas.tenantAdmin.sendOrgMessage,
        linkTenantUser: apis.talentSaas.tenant.employee.linkTenantUser,
        unlinkTenantUser: apis.talentSaas.tenant.employee.unlinkTenantUser,
        employeeList: apis.talentSaas.tenant.employee.list
      }),
      [
        apis.talentSaas.tenant.position.list,
        apis.talentSaas.tenant.position.create,
        apis.talentSaas.tenant.userList,
        apis.talentSaas.tenantAdmin.sendOrgMessage,
        apis.talentSaas.tenant.employee.linkTenantUser,
        apis.talentSaas.tenant.employee.unlinkTenantUser,
        apis.talentSaas.tenant.employee.list
      ]
    );
    // Setting.User(isNext TablePage) 已自带筛选，勿再挂一层空 Filter
    const renderSettingUserPage = useCallback(
      ({ title, titleExtra, children }) => (
        <Page title={title} extra={titleExtra}>
          {children}
        </Page>
      ),
      []
    );
    return (
      <AppChildrenRouter
        errorPage
        notFoundPage
        baseUrl={baseUrl}
        element={<Layout baseUrl={baseUrl} />}
        list={[
          {
            index: true,
            title: formatMessage({ id: 'tenantAdmin.home' }),
            element: <TenantHomeRedirect baseUrl={baseUrl} />
          },
          {
            path: 'profile',
            title: formatMessage({ id: 'tenantAdmin.home' }),
            element: <Home baseUrl={baseUrl} />
          },
          {
            path: 'home',
            title: formatMessage({ id: 'tenantAdmin.home' }),
            element: <Navigate to={`${baseUrl}/profile`} replace />
          },
          {
            path: 'market',
            title: formatMessage({ id: 'tenantAdmin.internalTalentMarket' }),
            element: (
              <Permissions request={TENANT_ADMIN_PERMISSIONS.talentMarketplace} type="error">
                <Page>
                  <TalentMarket
                    baseUrl={baseUrl}
                    apis={apis.talentSaas.tenant.market}
                    onMoreProfile={() => {
                      navigate(`${baseUrl}/employee`);
                    }}
                  />
                </Page>
              </Permissions>
            )
          },
          {
            path: 'profile/:id',
            title: formatMessage({ id: 'tenantAdmin.employeeProfile' }),
            element: (
              <Permissions request={TENANT_ADMIN_PERMISSIONS.talent} type="error">
                <Page title={formatMessage({ id: 'tenantAdmin.employeeProfile' })} back extra={<PrintButton contentRef={profileRef}>{formatMessage({ id: 'tenantAdmin.export' })}</PrintButton>}>
                  <div ref={profileRef}>
                    <TalentProfile
                      baseUrl={baseUrl}
                      apis={Object.assign({}, apis.talentSaas.tenant.employee, {
                        positionList: apis.talentSaas.tenant.position.list,
                        parseResume: apis.talentSaas.tenant.resume.parseFileId,
                        orgList: apis.tenant.orgList
                      })}
                      readinessReadOnly
                    />
                  </div>
                </Page>
              </Permissions>
            )
          },
          {
            path: 'employee',
            title: formatMessage({ id: 'tenantAdmin.peopleReadiness' }),
            elementProps: {
              withPeopleReadiness: true,
              apis: Object.assign({}, apis.talentSaas.tenant.employee, {
                positionList: apis.talentSaas.tenant.position.list,
                parseResume: apis.talentSaas.tenant.resume.parseFileId,
                orgList: apis.tenant.orgList,
                userList: Object.assign({}, apis.talentSaas.tenant.userList, {
                  params: {
                    filter: { status: 'open' }
                  }
                })
              }),
              onDetail: ({ colItem }) => {
                navigate(`${baseUrl}/profile/${colItem.id}`);
              },
              onPositionDetail: ({ colItem }) => {
                navigate(`${baseUrl}/position/${colItem.options?.position}`);
              },
              children: ({ peopleReadinessPortfolio, ...renderProps }) => (
                <Permissions request={TENANT_ADMIN_PERMISSIONS.employeeProfile} type="error">
                  <Page title={formatMessage({ id: 'tenantAdmin.peopleReadiness' })}>
                    <Flex vertical gap={16} style={{ width: '100%' }}>
                      {peopleReadinessPortfolio}
                      <TablePageRender {...renderProps} withPage={false} />
                    </Flex>
                  </Page>
                </Permissions>
              )
            },
            loader: () => import('@components/Employee')
          },
          {
            path: 'workforce',
            title: formatMessage({ id: 'tenantAdmin.workforceOverview' }),
            element: (
              <Permissions request={TENANT_ADMIN_PERMISSIONS.workforceOverview} type="error">
                <WorkforceOverview
                  baseUrl={baseUrl}
                  apis={Object.assign({}, apis.talentSaas.tenant.position, {
                    orgList: apis.tenant.orgList,
                    workforcePeopleSummary: apis.talentSaas.tenant.employee.workforcePeopleSummary
                  })}
                />
              </Permissions>
            )
          },
          {
            path: 'position',
            title: 'Position',
            elementProps: {
              apis: Object.assign({}, apis.talentSaas.tenant.position, {
                orgList: apis.tenant.orgList,
                userList: Object.assign({}, apis.talentSaas.tenant.userList, {
                  params: {
                    filter: { status: 'open' }
                  }
                })
              }),
              baseUrl,
              withInsightBanner: true,
              onDetail: ({ colItem }) => {
                navigate(`${baseUrl}/position/${colItem.id}`);
              },
              onCreate: () => {
                navigate(`${baseUrl}/position/create`);
              },
              onEdit: ({ data }) => {
                navigate(`${baseUrl}/position/${data.id}/edit`);
              },
              children: ({ insightBanner, workforceKpi, listKey, ...renderProps }) => (
                <Permissions request={TENANT_ADMIN_PERMISSIONS.positionManagement} type="error">
                  <Page title={formatMessage({ id: 'tenantAdmin.positionManagement' })}>
                    <Flex vertical gap={16} style={{ width: '100%' }}>
                      {workforceKpi}
                      {insightBanner}
                      <TablePageRender key={listKey} {...renderProps} withPage={false} />
                    </Flex>
                  </Page>
                </Permissions>
              )
            },
            loader: () => import('@components/Position')
          },
          {
            path: 'position/create',
            title: 'Position/Create',
            elementProps: {
              baseUrl,
              action: 'create',
              apis: Object.assign({}, apis.talentSaas.tenant.position, {
                orgList: apis.tenant.orgList,
                userList: Object.assign({}, apis.talentSaas.tenant.userList, {
                  params: {
                    filter: { status: 'open' }
                  }
                })
              }),
              children: ({ title, children }) => (
                <Permissions request={TENANT_ADMIN_PERMISSIONS.positionCreate} type="error">
                  <Page back title={title} noPadding>
                    {({ className, render }) => render({ className, children })}
                  </Page>
                </Permissions>
              )
            },
            loader: () => import('@components/Position/Form')
          },
          {
            path: 'position/:id/edit',
            title: 'Position/Edit',
            elementProps: {
              baseUrl,
              action: 'edit',
              apis: Object.assign({}, apis.talentSaas.tenant.position, {
                orgList: apis.tenant.orgList
              }),
              children: ({ title, children }) => (
                <Permissions request={TENANT_ADMIN_PERMISSIONS.positionEdit} type="error">
                  <Page back title={title} noPadding>
                    {({ className, render }) => render({ className, children })}
                  </Page>
                </Permissions>
              )
            },
            loader: () => import('@components/Position/Form')
          },
          {
            path: 'position/:id/talent/:employeeId',
            title: formatMessage({ id: 'tenantAdmin.employeeProfile' }),
            element: <PositionTalentRedirect baseUrl={baseUrl} />
          },
          {
            path: 'position/:id/invite-records',
            title: 'Position/InviteRecords',
            elementProps: {
              baseUrl,
              children: ({ title, children }) => (
                <Permissions request={TENANT_ADMIN_PERMISSIONS.positionInviteRecords} type="error">
                  <Page back title={title}>
                    {children}
                  </Page>
                </Permissions>
              )
            },
            loader: () => import('@components/Position/Detail/InviteRecords')
          },
          {
            path: 'position/:id',
            title: 'Position/Detail',
            element: (
              <PositionDetail
                baseUrl={baseUrl}
                apis={Object.assign({}, apis.talentSaas.tenant.position, {
                  orgList: apis.tenant.orgList,
                  employeeList: apis.talentSaas.tenant.employee.list
                })}
              >
                {({ title, extra, children, noPadding }) => (
                  <Permissions request={TENANT_ADMIN_PERMISSIONS.positionManagement} type="error">
                    <Page back title={title} extra={extra} noPadding={noPadding}>
                      {noPadding ? ({ className, render }) => render({ className, children }) : children}
                    </Page>
                  </Permissions>
                )}
              </PositionDetail>
            )
          },
          capabilities?.appManager && {
            path: 'apps',
            title: formatMessage({ id: 'tenantAdmin.appCenter' }),
            element: (
              <Permissions request={TENANT_ADMIN_PERMISSIONS.appCenter} type="error">
                <Page title={formatMessage({ id: 'tenantAdmin.appCenter' })}>
                  <RemoteLoader module="components-app-manager:Center" bordered={false} />
                </Page>
              </Permissions>
            )
          },
          // 左菜单展示的子应用页面：/ext/{应用}/{菜单}[/子路径]，菜单与权限由应用中心 centerMenus 裁剪
          capabilities?.appManager && {
            path: 'ext/:appName/*',
            title: 'SubApp',
            element: <SubAppPage baseUrl={baseUrl} />
          },
          {
            path: 'hiring/*',
            title: 'Hiring',
            loader: () => import('@components/TenantHiring')
          },
          {
            path: 'talent-review/*',
            title: 'TalentReview',
            elementProps: {
              baseUrl: `${baseUrl}/talent-review`,
              permissions: TENANT_ADMIN_PERMISSIONS
            },
            loader: () => import('@components/TalentReview')
          },
          {
            path: 'setting/company',
            title: 'Setting/Company',
            element: <Setting.Company baseUrl={`${baseUrl}/setting`}>{({ title, children }) => <Page title={title}>{children}</Page>}</Setting.Company>
          },
          {
            path: 'setting/org',
            title: 'Setting/Org',
            element: <Setting.Org baseUrl={`${baseUrl}/setting`}>{({ title, children }) => <Page title={title}>{children}</Page>}</Setting.Org>
          },
          {
            path: 'setting/user',
            title: 'Setting/User',
            element: (
              <Setting.User baseUrl={`${baseUrl}/setting`} apis={settingUserApis}>
                {renderSettingUserPage}
              </Setting.User>
            )
          },
          {
            path: 'setting/permission',
            title: 'Setting/Permission',
            element: <Setting.Permission baseUrl={`${baseUrl}/setting`}>{({ title, children }) => <Page title={title}>{children}</Page>}</Setting.Permission>
          }
        ].filter(Boolean)}
      />
    );
  })
);

export default TenantAdmin;
