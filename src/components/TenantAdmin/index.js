import { useCallback, useMemo, useRef, useState } from 'react';
import { App, Button, Flex } from 'antd';
import AppChildrenRouter from '@kne/app-children-router';
import Layout from './Layout';
import { Page } from '@kne/system-layout';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import RemoteLoader, { createWithRemoteLoader } from '@kne/remote-loader';
import TalentMarket from '@components/TalentMarket';
import PositionDetail from '@components/Position/Detail';
import Home from './Home';
import TalentProfileWithModules from './TalentProfileWithModules';
import SubAppPage from './SubAppPage';
import TenantHomeRedirect from './TenantHomeRedirect';
import WorkforceOverview from '@components/WorkforceOverview';
import withLocale from './withLocale';
import { useIntl } from '@kne/react-intl';
import { TENANT_ADMIN_PERMISSIONS } from './constants';
import { TENANT_ROUTE, tenantHref } from './tenantRoutes';

const PositionTalentRedirect = ({ baseUrl }) => {
  const { employeeId } = useParams();
  return <Navigate to={employeeId ? tenantHref(baseUrl, TENANT_ROUTE.strategy.employeeDetail(employeeId)) : tenantHref(baseUrl, TENANT_ROUTE.strategy.position)} replace />;
};

const LegacyTo = ({ baseUrl, to }) => <Navigate to={tenantHref(baseUrl, to)} replace />;

const LegacyMap = ({ baseUrl, map }) => {
  const params = useParams();
  return <Navigate to={tenantHref(baseUrl, map(params))} replace />;
};

const LegacyTalentReview = ({ baseUrl }) => {
  const params = useParams();
  const rest = params['*'] ? `/${params['*']}` : '';
  return <Navigate to={tenantHref(baseUrl, `${TENANT_ROUTE.management.talentReview}${rest}`)} replace />;
};

const LegacyExt = ({ baseUrl }) => {
  const { appName, '*': rest } = useParams();
  const suffix = rest ? `/${rest}` : '';
  return <Navigate to={tenantHref(baseUrl, `/development/ext/${appName}${suffix}`)} replace />;
};

/** 旧路径 → 新模块前缀路径（书签 / 外链兼容） */
const legacyRedirects = baseUrl =>
  [
    { path: 'workforce', element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.strategy.workforce} /> },
    { path: 'position/create', element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.strategy.positionCreate} /> },
    { path: 'position/:id/edit', element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.strategy.positionEdit(id)} /> },
    { path: 'position/:id/invite-records', element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.strategy.positionInviteRecords(id)} /> },
    { path: 'position/:id/talent/:employeeId', element: <LegacyMap baseUrl={baseUrl} map={({ employeeId }) => TENANT_ROUTE.strategy.employeeDetail(employeeId)} /> },
    { path: 'position/:id', element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.strategy.positionDetail(id)} /> },
    { path: 'position', element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.strategy.position} /> },
    { path: 'employee', element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.strategy.employee} /> },
    { path: 'profile/:id', element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.strategy.employeeDetail(id)} /> },
    { path: 'market/position/:id', element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.general.positionDetail(id)} /> },
    { path: 'market/position', element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.general.position} /> },
    { path: 'market/employee/:id', element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.general.employeeDetail(id)} /> },
    { path: 'market/employee', element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.general.employee} /> },
    { path: 'market', element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.management.market} /> },
    { path: 'talent-review/*', element: <LegacyTalentReview baseUrl={baseUrl} /> },
    { path: 'ext/:appName/*', element: <LegacyExt baseUrl={baseUrl} /> }
  ].map(item => ({ ...item, title: 'Redirect' }));

const TenantAdmin = createWithRemoteLoader({
  modules: ['components-admin:Tenant@Setting', 'components-core:Global@usePreset', 'components-admin:BizUnit@TablePageRender', 'components-core:File@PrintButton', 'components-core:Permissions']
})(
  withLocale(({ remoteModules, baseUrl }) => {
    const { formatMessage } = useIntl();
    const { message } = App.useApp();
    const [Setting, usePreset, TablePageRender, PrintButton, Permissions] = remoteModules;
    const { apis, capabilities, ajax } = usePreset();
    const profileRef = useRef(null);
    const navigate = useNavigate();
    const [syncingEmployees, setSyncingEmployees] = useState(false);
    const href = path => tenantHref(baseUrl, path);

    const notifyLeaderUserSync = useCallback(
      sync => {
        if (sync === 'skipped_empty') {
          message.warning(formatMessage({ id: 'tenantAdmin.leaderSyncEmpty' }));
        } else if (sync === 'skipped_ambiguous') {
          message.warning(formatMessage({ id: 'tenantAdmin.leaderSyncAmbiguous' }));
        } else if (sync === 'synced') {
          message.success(formatMessage({ id: 'tenantAdmin.leaderSyncOk' }));
        }
      },
      [formatMessage, message]
    );
    const settingUserApis = useMemo(
      () => ({
        positionList: apis.talentSaas.tenant.position.list,
        positionCreate: apis.talentSaas.tenant.position.create,
        positionDetail: apis.talentSaas.tenant.position.detail,
        list: apis.talentSaas.tenant.userList,
        sendOrgMessage: apis.talentSaas.tenantAdmin.sendOrgMessage,
        linkTenantUser: apis.talentSaas.tenant.employee.linkTenantUser,
        unlinkTenantUser: apis.talentSaas.tenant.employee.unlinkTenantUser,
        employeeList: apis.talentSaas.tenant.employee.list,
        autoLinkByContact: apis.talentSaas.tenant.employee.autoLinkByContact,
        reconcileFromUsers: apis.talentSaas.tenant.employee.reconcileFromUsers
      }),
      [
        apis.talentSaas.tenant.position.list,
        apis.talentSaas.tenant.position.create,
        apis.talentSaas.tenant.position.detail,
        apis.talentSaas.tenant.userList,
        apis.talentSaas.tenantAdmin.sendOrgMessage,
        apis.talentSaas.tenant.employee.linkTenantUser,
        apis.talentSaas.tenant.employee.unlinkTenantUser,
        apis.talentSaas.tenant.employee.list,
        apis.talentSaas.tenant.employee.autoLinkByContact,
        apis.talentSaas.tenant.employee.reconcileFromUsers
      ]
    );
    const settingOrgApis = useMemo(() => {
      const baseSave = apis.tenant?.orgSave || apis.tenant?.org?.save;
      const baseCreate = apis.tenant?.orgCreate || apis.tenant?.org?.create;
      const setLeader = apis.talentSaas?.tenant?.org?.setLeaderPosition;
      if (!setLeader || !ajax) {
        return {
          positionList: apis.talentSaas.tenant.position.list
        };
      }
      const syncLeaderAfterWrite = async (orgId, data) => {
        if (orgId == null || orgId === '') {
          return;
        }
        const leaderPositionId = data?.options?.leaderPositionId ?? data?.leaderPositionId ?? null;
        const { data: syncRes } = await ajax(
          Object.assign({}, setLeader, {
            data: {
              id: String(orgId),
              leaderPositionId: leaderPositionId == null || leaderPositionId === '' ? null : leaderPositionId
            }
          })
        );
        if (syncRes?.code === 0) {
          notifyLeaderUserSync(syncRes?.data?.leaderUserSync);
        }
      };
      const wrap = base =>
        base
          ? Object.assign({}, base, {
              loader: async ({ data }) => {
                const { data: resData } = await ajax(Object.assign({}, base, { data }));
                if (resData?.code !== 0) {
                  return resData;
                }
                const orgId = data?.id ?? resData?.data?.id;
                try {
                  await syncLeaderAfterWrite(orgId, data);
                } catch (e) {
                  // 基础字段已保存；负责人岗位回写失败不阻断
                }
                return resData;
              }
            })
          : base;
      return {
        positionList: apis.talentSaas.tenant.position.list,
        save: wrap(baseSave),
        create: wrap(baseCreate)
      };
    }, [ajax, apis.tenant, apis.talentSaas.tenant.position.list, apis.talentSaas.tenant.org?.setLeaderPosition, notifyLeaderUserSync]);

    const handleSyncEmployees = useCallback(async () => {
      const api = apis.talentSaas?.tenant?.employee?.reconcileFromUsers;
      if (!api || !ajax) {
        return;
      }
      setSyncingEmployees(true);
      try {
        const { data: resData } = await ajax(Object.assign({}, api, { data: {} }));
        if (resData?.code !== 0) {
          message.error(resData?.msg || formatMessage({ id: 'tenantAdmin.syncEmployeesFailed' }));
          return;
        }
        const results = resData?.data?.results || [];
        const counts = results.reduce(
          (acc, item) => {
            const status = item?.status;
            if (status === 'created') acc.created += 1;
            else if (status === 'linked') acc.linked += 1;
            else if (status === 'skipped_no_contact') acc.noContact += 1;
            else if (status === 'conflict') acc.conflict += 1;
            return acc;
          },
          { created: 0, linked: 0, noContact: 0, conflict: 0 }
        );
        message.success(
          formatMessage(
            { id: 'tenantAdmin.syncEmployeesDone' },
            {
              created: counts.created,
              linked: counts.linked,
              noContact: counts.noContact,
              conflict: counts.conflict
            }
          )
        );
      } catch (e) {
        message.error(formatMessage({ id: 'tenantAdmin.syncEmployeesFailed' }));
      } finally {
        setSyncingEmployees(false);
      }
    }, [ajax, apis.talentSaas?.tenant?.employee?.reconcileFromUsers, formatMessage, message]);

    // Setting.User(isNext TablePage) 已自带筛选，勿再挂一层空 Filter
    const renderSettingUserPage = useCallback(
      ({ title, titleExtra, children }) => (
        <Page
          title={title}
          extra={
            <Flex gap={8} align="center" wrap="wrap">
              <Button loading={syncingEmployees} onClick={handleSyncEmployees}>
                {formatMessage({ id: 'tenantAdmin.syncEmployeesAll' })}
              </Button>
              {titleExtra}
            </Flex>
          }
        >
          {children}
        </Page>
      ),
      [formatMessage, handleSyncEmployees, syncingEmployees]
    );

    const positionApis = Object.assign({}, apis.talentSaas.tenant.position, {
      orgList: apis.tenant.orgList,
      userList: Object.assign({}, apis.talentSaas.tenant.userList, {
        params: { filter: { status: 'open' } }
      })
    });
    const employeeApis = Object.assign({}, apis.talentSaas.tenant.employee, {
      positionList: apis.talentSaas.tenant.position.list,
      parseResume: apis.talentSaas.tenant.resume.parseFileId,
      orgList: apis.tenant.orgList,
      userList: Object.assign({}, apis.talentSaas.tenant.userList, {
        params: { filter: { status: 'open' } }
      })
    });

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
            element: <Navigate to={href(TENANT_ROUTE.general.profile)} replace />
          },

          // ——— 组织人才战略 /strategy ———
          {
            path: 'strategy/workforce',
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
            path: 'strategy/position',
            title: 'Position',
            elementProps: {
              apis: positionApis,
              baseUrl,
              listPath: TENANT_ROUTE.strategy.position,
              withInsightBanner: true,
              onDetail: ({ colItem }) => navigate(href(TENANT_ROUTE.strategy.positionDetail(colItem.id))),
              onCreate: () => navigate(href(TENANT_ROUTE.strategy.positionCreate)),
              onEdit: ({ data }) => navigate(href(TENANT_ROUTE.strategy.positionEdit(data.id))),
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
            path: 'strategy/position/create',
            title: 'Position/Create',
            elementProps: {
              baseUrl,
              listPath: TENANT_ROUTE.strategy.position,
              action: 'create',
              apis: positionApis,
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
            path: 'strategy/position/:id/edit',
            title: 'Position/Edit',
            elementProps: {
              baseUrl,
              listPath: TENANT_ROUTE.strategy.position,
              action: 'edit',
              apis: Object.assign({}, apis.talentSaas.tenant.position, { orgList: apis.tenant.orgList }),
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
            path: 'strategy/position/:id/talent/:employeeId',
            title: formatMessage({ id: 'tenantAdmin.employeeProfile' }),
            element: <PositionTalentRedirect baseUrl={baseUrl} />
          },
          {
            path: 'strategy/position/:id/invite-records',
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
            path: 'strategy/position/:id',
            title: 'Position/Detail',
            element: (
              <PositionDetail
                baseUrl={baseUrl}
                listPath={TENANT_ROUTE.strategy.position}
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
          {
            path: 'strategy/employee/:id',
            title: formatMessage({ id: 'tenantAdmin.employeeProfile' }),
            element: (
              <Permissions request={TENANT_ADMIN_PERMISSIONS.talent} type="error">
                <Page title={formatMessage({ id: 'tenantAdmin.employeeProfile' })} back extra={<PrintButton contentRef={profileRef}>{formatMessage({ id: 'tenantAdmin.export' })}</PrintButton>}>
                  <div ref={profileRef}>
                    <TalentProfileWithModules
                      baseUrl={baseUrl}
                      positionPath="strategy/position"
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
            path: 'strategy/employee',
            title: formatMessage({ id: 'tenantAdmin.peopleReadiness' }),
            elementProps: {
              withPeopleReadiness: true,
              apis: employeeApis,
              onDetail: ({ colItem }) => navigate(href(TENANT_ROUTE.strategy.employeeDetail(colItem.id))),
              onPositionDetail: ({ colItem }) => {
                const positionId = colItem.options?.position?.id || colItem.options?.position;
                if (positionId) {
                  navigate(href(TENANT_ROUTE.strategy.positionDetail(positionId)));
                }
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

          // ——— 通用 · 岗位 / 员工（原内部人才市场列表） ———
          {
            path: 'general/position',
            title: 'Position',
            elementProps: {
              apis: positionApis,
              baseUrl,
              listMode: 'market',
              listPath: TENANT_ROUTE.general.position,
              withInsightBanner: false,
              onDetail: ({ colItem }) => navigate(href(TENANT_ROUTE.general.positionDetail(colItem.id))),
              children: ({ listKey, ...renderProps }) => (
                <Permissions request={TENANT_ADMIN_PERMISSIONS.marketPosition} type="error">
                  <Page title={formatMessage({ id: 'tenantAdmin.positionList' })}>
                    <TablePageRender key={listKey} {...renderProps} withPage={false} />
                  </Page>
                </Permissions>
              )
            },
            loader: () => import('@components/Position')
          },
          {
            path: 'general/position/:id',
            title: 'Position/Detail',
            element: (
              <PositionDetail
                baseUrl={baseUrl}
                listMode="market"
                listPath={TENANT_ROUTE.general.position}
                apis={Object.assign({}, apis.talentSaas.tenant.position, {
                  orgList: apis.tenant.orgList,
                  employeeList: apis.talentSaas.tenant.employee.list
                })}
              >
                {({ title, extra, children, noPadding }) => (
                  <Permissions request={TENANT_ADMIN_PERMISSIONS.marketPosition} type="error">
                    <Page back title={title} extra={extra} noPadding={noPadding}>
                      {noPadding ? ({ className, render }) => render({ className, children }) : children}
                    </Page>
                  </Permissions>
                )}
              </PositionDetail>
            )
          },
          {
            path: 'general/employee/:id',
            title: formatMessage({ id: 'tenantAdmin.marketEmployeeDetail' }),
            element: (
              <Permissions request={TENANT_ADMIN_PERMISSIONS.marketEmployee} type="error">
                <Page title={formatMessage({ id: 'tenantAdmin.marketEmployeeDetail' })} back extra={<PrintButton contentRef={profileRef}>{formatMessage({ id: 'tenantAdmin.export' })}</PrintButton>}>
                  <div ref={profileRef}>
                    <TalentProfileWithModules
                      baseUrl={baseUrl}
                      positionPath="general/position"
                      apis={Object.assign({}, apis.talentSaas.tenant.employee, {
                        positionList: apis.talentSaas.tenant.position.list,
                        parseResume: apis.talentSaas.tenant.resume.parseFileId,
                        orgList: apis.tenant.orgList
                      })}
                    />
                  </div>
                </Page>
              </Permissions>
            )
          },
          {
            path: 'general/employee',
            title: formatMessage({ id: 'tenantAdmin.employeeList' }),
            elementProps: {
              listMode: 'market',
              withPeopleReadiness: false,
              apis: employeeApis,
              onDetail: ({ colItem }) => navigate(href(TENANT_ROUTE.general.employeeDetail(colItem.id))),
              onPositionDetail: ({ colItem }) => {
                const positionId = colItem.options?.position?.id || colItem.options?.position;
                if (positionId) {
                  navigate(href(TENANT_ROUTE.general.positionDetail(positionId)));
                }
              },
              children: renderProps => (
                <Permissions request={TENANT_ADMIN_PERMISSIONS.marketEmployee} type="error">
                  <Page title={formatMessage({ id: 'tenantAdmin.employeeList' })}>
                    <TablePageRender {...renderProps} withPage={false} />
                  </Page>
                </Permissions>
              )
            },
            loader: () => import('@components/Employee')
          },

          // ——— 人才管理 /management ———
          // 市场岗位/员工列表已并入通用；旧地址重定向
          {
            path: 'management/market/position/:id',
            title: 'Redirect',
            element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.general.positionDetail(id)} />
          },
          {
            path: 'management/market/position',
            title: 'Redirect',
            element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.general.position} />
          },
          {
            path: 'management/market/employee/:id',
            title: 'Redirect',
            element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.general.employeeDetail(id)} />
          },
          {
            path: 'management/market/employee',
            title: 'Redirect',
            element: <LegacyTo baseUrl={baseUrl} to={TENANT_ROUTE.general.employee} />
          },
          {
            path: 'management/market',
            title: formatMessage({ id: 'tenantAdmin.internalTalentMarket' }),
            element: (
              <Permissions request={TENANT_ADMIN_PERMISSIONS.talentMarketplace} type="error">
                <Page>
                  <TalentMarket baseUrl={baseUrl} apis={apis.talentSaas.tenant.market} onMoreProfile={() => navigate(href(TENANT_ROUTE.general.employee))} />
                </Page>
              </Permissions>
            )
          },
          {
            path: 'management/talent-review/*',
            title: 'TalentReview',
            elementProps: {
              baseUrl: `${baseUrl}/management/talent-review`,
              permissions: TENANT_ADMIN_PERMISSIONS
            },
            loader: () => import('@components/TalentReview')
          },

          {
            path: 'ta/models',
            title: 'Redirect',
            element: <Navigate to={tenantHref(baseUrl, TENANT_ROUTE.acquisition.models)} replace />
          },
          {
            path: 'ta/models/:id',
            title: 'Redirect',
            element: <LegacyMap baseUrl={baseUrl} map={({ id }) => TENANT_ROUTE.acquisition.modelDetail(id)} />
          },
          {
            path: 'ta/*',
            title: 'TalentAcquisition',
            elementProps: {
              baseUrl: `${baseUrl}/ta`
            },
            loader: () => import('@components/TalentAcquisition')
          },
          {
            path: 'ai-interview/*',
            title: 'TalentAcquisitionModels',
            elementProps: {
              baseUrl: `${baseUrl}/ai-interview`
            },
            loader: () => import('@components/TalentAcquisition')
          },

          // ——— 人才发展 /development ———
          capabilities?.appManager && {
            path: 'development/ext/:appName/*',
            title: 'SubApp',
            element: <SubAppPage baseUrl={baseUrl} routePrefix="development/ext" />
          },

          // ——— 通用 ———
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
          {
            path: 'hiring/*',
            title: 'Hiring',
            loader: () => import('@components/TenantHiring')
          },
          {
            path: 'setting/company',
            title: 'Setting/Company',
            element: <Setting.Company baseUrl={`${baseUrl}/setting`}>{({ title, children }) => <Page title={title}>{children}</Page>}</Setting.Company>
          },
          {
            path: 'setting/org',
            title: 'Setting/Org',
            element: (
              <Setting.Org baseUrl={`${baseUrl}/setting`} apis={settingOrgApis}>
                {({ title, children }) => <Page title={title}>{children}</Page>}
              </Setting.Org>
            )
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
          },
          {
            path: 'setting/mail',
            title: 'Setting/Mail',
            element: (
              <Setting.Mail baseUrl={`${baseUrl}/setting`} renderFooter={actions => <Page.Footer>{actions}</Page.Footer>}>
                {({ title, children }) => <Page title={title}>{children}</Page>}
              </Setting.Mail>
            )
          },
          {
            path: 'setting/mfa',
            title: 'Setting/Mfa',
            element: (
              <Setting.Mfa baseUrl={`${baseUrl}/setting`} renderFooter={actions => <Page.Footer>{actions}</Page.Footer>}>
                {({ title, children }) => <Page title={title}>{children}</Page>}
              </Setting.Mfa>
            )
          },

          // 旧路径兼容（放最后，避免盖住新路由）
          ...legacyRedirects(baseUrl)
        ].filter(Boolean)}
      />
    );
  })
);

export default TenantAdmin;
