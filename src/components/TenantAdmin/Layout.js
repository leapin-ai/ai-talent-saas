import { useEffect, useMemo, useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import SystemLayout from '@kne/system-layout';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import '@kne/system-layout/dist/index.css';
import withLocale from './withLocale';
import { useIntl } from '@kne/react-intl';
import { TENANT_ADMIN_PERMISSIONS } from './constants';
import TenantThemeProvider from '../../commons/TenantThemeProvider';
import { resolveTenantThemeColor } from '../../commons/themeColor';
import { withPublicUrl } from '../../commons/publicUrl';
import { getOidcClient } from '../../commons/oidcClient';
import { layoutAvatar, layoutLogo } from '../../commons/layoutMedia';
import { useFetch } from '@kne/react-fetch';
import { SubAppMenusProvider, flattenMenus } from './SubAppMenus';
import ModuleSwitcher from './ModuleSwitcher';
import TenantProfile, { stopProfileTrigger } from '../TenantProfile';
import moduleSwitcherStyle from './moduleSwitcher.module.scss';
import {
  MODULE_ACQUISITION,
  MODULE_DEVELOPMENT,
  MODULE_KEYS,
  MODULE_MANAGEMENT,
  MODULE_STRATEGY,
  firstNavigablePath,
  isCoachApp,
  isTrainingApp,
  readStoredModule,
  resolveLandingTarget,
  resolveModuleFromPath,
  writeStoredModule
} from './menuModules';
import { TENANT_ROUTE } from './tenantRoutes';
import {
  WorkforceMenuIcon,
  TalentsMenuIcon,
  ProfileMenuIcon,
  MarketMenuIcon,
  AppCenterMenuIcon,
  resolveSubAppMenuIcon,
  CompanyMenuIcon,
  OrgMenuIcon,
  UserMenuIcon,
  PermissionMenuIcon,
  MailSettingMenuIcon,
  MfaSettingMenuIcon,
  SwitchTenantMenuIcon,
  LogoutMenuIcon,
  TalentReviewProjectsMenuIcon,
  TalentReviewParticipantsMenuIcon,
  TalentReviewModelsMenuIcon,
  WorkforceOverviewMenuIcon,
  StrategyModuleIcon,
  ManagementModuleIcon,
  DevelopmentModuleIcon,
  AcquisitionModuleIcon
} from './MenuIcons';

const Layout = createWithRemoteLoader({
  modules: [
    'components-admin:Tenant@Authenticate',
    'components-core:Permissions',
    'components-core:Permissions@usePermissionsPass',
    'components-admin:Account@Language',
    'components-core:Global@SetGlobal',
    'components-core:Global@usePreset',
    'components-core:Image'
  ]
})(
  withLocale(({ remoteModules, baseUrl, children }) => {
    const { formatMessage, locale } = useIntl();
    const [Authenticate, Permissions, usePermissionsPass, Language, SetGlobal, usePreset, Image] = remoteModules;
    const { capabilities, apis } = usePreset();
    const { data: talentReviewStatus } = useFetch(Object.assign({}, apis.talentSaas.tenant.talentReview.setting));
    // 可用租户数 ≤1 时侧栏不展示「切换租户」
    const { data: availableTenants } = useFetch(apis.tenant?.availableList ? Object.assign({}, apis.tenant.availableList) : { auto: false });
    const canSwitchTenant = (availableTenants?.list || []).length > 1;
    // 应用中心版本不含 centerMenus（旧版 components-app-manager）或未启用应用中心时，不请求也不展示子应用菜单
    const subAppMenusApi = capabilities?.appManager ? apis.appManager?.centerMenus : null;
    const logout = () => getOidcClient().logout();
    return (
      <Authenticate>
        {({ global }) => {
          const { tenantUserInfo, tenant } = global;
          const themeColor = resolveTenantThemeColor({ tenant, tenantUserInfo });
          return (
            <TenantThemeProvider themeColor={themeColor} SetGlobal={SetGlobal}>
              <Permissions request={['tenant-admin']} type="error">
                <SubAppMenusProvider api={subAppMenusApi} tenantId={tenant?.id}>
                  {subApps => (
                    <TenantAdminMenu
                      baseUrl={baseUrl}
                      appManagerEnabled={!!capabilities?.appManager}
                      subApps={subApps}
                      locale={locale}
                      talentReviewEnabled={!!talentReviewStatus?.configured}
                      canSwitchTenant={canSwitchTenant}
                      tenant={tenant}
                      tenantUserInfo={tenantUserInfo}
                      reload={global.reload}
                      logout={logout}
                      formatMessage={formatMessage}
                      usePermissionsPass={usePermissionsPass}
                      Language={Language}
                      Image={Image}
                    >
                      {children || <Outlet />}
                    </TenantAdminMenu>
                  )}
                </SubAppMenusProvider>
              </Permissions>
            </TenantThemeProvider>
          );
        }}
      </Authenticate>
    );
  })
);

const stripBasePath = (pathname, baseUrl) => {
  if (!baseUrl) {
    return pathname || '';
  }
  const base = baseUrl.replace(/\/$/, '');
  if (!base) {
    return pathname || '';
  }
  if (pathname === base) {
    return '/';
  }
  if (pathname.startsWith(`${base}/`)) {
    return pathname.slice(base.length) || '/';
  }
  return pathname || '';
};

const TenantAdminMenu = props => (
  <TenantProfile tenantUser={props.tenantUserInfo} reload={props.reload}>
    {({ open, Trigger }) => <TenantAdminMenuInner {...props} openProfile={open} ProfileTrigger={Trigger} />}
  </TenantProfile>
);

const TenantAdminMenuInner = ({
  baseUrl,
  appManagerEnabled,
  subApps,
  locale,
  talentReviewEnabled,
  canSwitchTenant,
  tenant,
  tenantUserInfo,
  logout,
  formatMessage,
  usePermissionsPass,
  Language,
  Image,
  openProfile,
  ProfileTrigger,
  children
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const allowHome = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.home });
  const allowTalentMarketplace = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.talentMarketplace });
  const allowMarketPosition = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.marketPosition });
  const allowMarketEmployee = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.marketEmployee });
  const allowWorkforceOverview = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.workforceOverview });
  const allowPositionManagement = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.positionManagement });
  const allowEmployeeProfile = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.employeeProfile });
  const allowAppCenter = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.appCenter });
  const allowAiOnboarding = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.aiOnboarding });
  const allowTalentCoach = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.talentCoach });
  const allowTalentReview = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.talentReview });
  const allowTaJobs = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.taJobs });
  const allowTaCandidates = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.taCandidates });
  const allowTaModels = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.taModels });
  const showTalentReview = talentReviewEnabled && allowTalentReview;
  const allowCompanySetting = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.companySetting });
  const allowOrgSetting = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.orgSetting });
  const allowUserManagement = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.userManagement });
  const allowPermissionSetting = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.permissionSetting });
  const allowMailSetting = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.mailSetting });
  const allowMfaSetting = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.mfaSetting });

  const t = (id, values) => formatMessage({ id: `tenantAdmin.${id}`, defaultMessage: id }, values);

  const marketMenuGroup = {
    group: 'internalTalentMarket',
    groupLabel: t('internalTalentMarket')
  };

  const talentReviewGroup = {
    group: 'talentIntelligence',
    groupLabel: t('talentIntelligence')
  };

  const strategyItems = useMemo(
    () =>
      [
        allowWorkforceOverview
          ? {
              label: t('workforceOverview'),
              path: TENANT_ROUTE.strategy.workforce,
              toolbar: true,
              icon: <WorkforceOverviewMenuIcon />
            }
          : null,
        allowPositionManagement
          ? {
              label: t('workforceReadiness'),
              path: TENANT_ROUTE.strategy.position,
              icon: <WorkforceMenuIcon />
            }
          : null,
        allowEmployeeProfile
          ? {
              label: t('peopleReadiness'),
              path: TENANT_ROUTE.strategy.employee,
              icon: <TalentsMenuIcon />
            }
          : null
      ].filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- formatMessage/t stable enough per locale
    [allowWorkforceOverview, allowPositionManagement, allowEmployeeProfile, locale]
  );

  const managementItems = useMemo(
    () =>
      [
        allowTalentMarketplace
          ? Object.assign({}, marketMenuGroup, {
              path: TENANT_ROUTE.management.market,
              label: t('marketDiscover'),
              toolbar: true,
              icon: <MarketMenuIcon />
            })
          : null,
        showTalentReview
          ? Object.assign({}, talentReviewGroup, {
              label: t('talentReviewProjects'),
              path: TENANT_ROUTE.management.talentReviewProjects,
              icon: <TalentReviewProjectsMenuIcon />
            })
          : null,
        showTalentReview
          ? Object.assign({}, talentReviewGroup, {
              label: t('talentReviewParticipants'),
              path: TENANT_ROUTE.management.talentReviewParticipants,
              icon: <TalentReviewParticipantsMenuIcon />
            })
          : null,
        showTalentReview
          ? Object.assign({}, talentReviewGroup, {
              label: t('talentReviewModels'),
              path: TENANT_ROUTE.management.talentReviewModels,
              icon: <TalentReviewModelsMenuIcon />
            })
          : null
      ].filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowTalentMarketplace, showTalentReview, locale]
  );

  const acquisitionItems = useMemo(
    () =>
      [
        allowTaJobs
          ? {
              label: t('taJobs'),
              path: TENANT_ROUTE.acquisition.jobs,
              toolbar: true,
              icon: <WorkforceMenuIcon />
            }
          : null,
        allowTaCandidates
          ? {
              label: t('taCandidates'),
              path: TENANT_ROUTE.acquisition.candidates,
              icon: <TalentsMenuIcon />
            }
          : null,
        allowTaModels
          ? {
              label: t('taModels'),
              path: TENANT_ROUTE.acquisition.models,
              icon: <TalentReviewModelsMenuIcon />
            }
          : null
      ].filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowTaJobs, allowTaCandidates, allowTaModels, locale]
  );

  const developmentItems = useMemo(() => {
    if (!appManagerEnabled) {
      return [];
    }

    const toLeaves = apps =>
      (apps || []).flatMap(app =>
        flattenMenus(app.menus, locale).map(({ menu, parent, label }) => ({
          app,
          menu,
          parent,
          label,
          path: TENANT_ROUTE.development.ext(app.name, menu.fullKey),
          // 优先 iconSvg 内联跟侧栏色；base 仅作无 iconSvg 时的相对路径补全
          icon: resolveSubAppMenuIcon(menu.icon || parent?.icon, app.baseUrl || app.remote?.url, menu.iconSvg || parent?.iconSvg)
        }))
      );

    const sectionItems = ({ allow, apps, groupKey, groupLabel, emptyKey, emptyLabel }) => {
      if (!allow) {
        return [];
      }
      const leaves = toLeaves(apps);
      if (!leaves.length) {
        return [
          {
            key: emptyKey,
            group: groupKey,
            groupLabel,
            label: emptyLabel,
            onClick: () => {}
          }
        ];
      }
      if (leaves.length === 1) {
        const only = leaves[0];
        return [
          {
            group: groupKey,
            groupLabel,
            path: only.path,
            label: groupLabel,
            icon: only.icon
          }
        ];
      }
      return leaves.map(item => ({
        group: groupKey,
        groupLabel,
        label: item.label,
        path: item.path,
        icon: item.icon
      }));
    };

    return [
      ...sectionItems({
        allow: allowAiOnboarding,
        apps: (subApps || []).filter(app => isTrainingApp(app, locale)),
        groupKey: 'aiOnboarding',
        groupLabel: t('aiOnboarding'),
        emptyKey: 'ai-onboarding-empty',
        emptyLabel: t('aiOnboardingEmpty')
      }),
      ...sectionItems({
        allow: allowTalentCoach,
        apps: (subApps || []).filter(app => isCoachApp(app, locale)),
        groupKey: 'talentCoach',
        groupLabel: t('talentCoach'),
        emptyKey: 'talent-coach-empty',
        emptyLabel: t('talentCoachEmpty')
      })
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowAiOnboarding, allowTalentCoach, appManagerEnabled, subApps, locale]);

  const globalMenus = useMemo(
    () =>
      [
        allowHome
          ? {
              group: 'global',
              groupLabel: t('globalNav'),
              path: '/profile',
              label: t('myProfile'),
              toolbar: true,
              icon: <ProfileMenuIcon />
            }
          : null,
        allowMarketPosition
          ? {
              group: 'global',
              groupLabel: t('globalNav'),
              path: TENANT_ROUTE.general.position,
              label: t('positionList'),
              icon: <WorkforceMenuIcon />
            }
          : null,
        allowMarketEmployee
          ? {
              group: 'global',
              groupLabel: t('globalNav'),
              path: TENANT_ROUTE.general.employee,
              label: t('employeeList'),
              icon: <TalentsMenuIcon />
            }
          : null,
        appManagerEnabled && allowAppCenter
          ? {
              group: 'global',
              groupLabel: t('globalNav'),
              label: t('appCenter'),
              path: '/apps',
              icon: <AppCenterMenuIcon />
            }
          : null,
        allowCompanySetting
          ? {
              group: 'tenantSetting',
              groupLabel: t('settings'),
              label: t('companyInfo'),
              path: '/setting/company',
              icon: <CompanyMenuIcon />
            }
          : null,
        allowOrgSetting
          ? {
              group: 'tenantSetting',
              groupLabel: t('settings'),
              label: t('orgStructure'),
              path: '/setting/org',
              icon: <OrgMenuIcon />
            }
          : null,
        allowUserManagement
          ? {
              group: 'tenantSetting',
              groupLabel: t('settings'),
              label: t('userManagement'),
              path: '/setting/user',
              toolbar: true,
              icon: <UserMenuIcon />
            }
          : null,
        allowPermissionSetting
          ? {
              group: 'tenantSetting',
              groupLabel: t('settings'),
              label: t('permissionManagement'),
              path: '/setting/permission',
              icon: <PermissionMenuIcon />
            }
          : null,
        allowMailSetting
          ? {
              group: 'tenantSetting',
              groupLabel: t('settings'),
              label: t('mailSetting'),
              path: '/setting/mail',
              icon: <MailSettingMenuIcon />
            }
          : null,
        allowMfaSetting
          ? {
              group: 'tenantSetting',
              groupLabel: t('settings'),
              label: t('mfaSetting'),
              path: '/setting/mfa',
              icon: <MfaSettingMenuIcon />
            }
          : null,
        {
          group: 'account',
          groupLabel: t('account'),
          label: t('profile'),
          icon: <UserMenuIcon />,
          onClick: openProfile
        },
        canSwitchTenant
          ? {
              group: 'account',
              groupLabel: t('account'),
              label: t('switchTenant'),
              icon: <SwitchTenantMenuIcon />,
              onClick: () => {
                window.location.href = withPublicUrl('/login-tenant');
              }
            }
          : null,
        {
          group: 'account',
          groupLabel: t('account'),
          label: t('logout'),
          icon: <LogoutMenuIcon />,
          onClick: logout
        }
      ].filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      allowHome,
      allowMarketPosition,
      allowMarketEmployee,
      appManagerEnabled,
      allowAppCenter,
      allowCompanySetting,
      allowOrgSetting,
      allowUserManagement,
      allowPermissionSetting,
      allowMailSetting,
      allowMfaSetting,
      canSwitchTenant,
      locale,
      logout,
      openProfile
    ]
  );

  const moduleItemsMap = useMemo(
    () => ({
      [MODULE_STRATEGY]: strategyItems,
      [MODULE_MANAGEMENT]: managementItems,
      [MODULE_ACQUISITION]: acquisitionItems,
      [MODULE_DEVELOPMENT]: developmentItems
    }),
    [strategyItems, managementItems, acquisitionItems, developmentItems]
  );

  const availableModules = useMemo(() => {
    const defs = [
      {
        key: MODULE_STRATEGY,
        label: t('moduleStrategy'),
        description: t('moduleStrategyDesc'),
        icon: <StrategyModuleIcon />,
        tone: 'indigo',
        items: strategyItems
      },
      {
        key: MODULE_MANAGEMENT,
        label: t('moduleManagement'),
        description: t('moduleManagementDesc'),
        icon: <ManagementModuleIcon />,
        tone: 'teal',
        items: managementItems
      },
      {
        key: MODULE_ACQUISITION,
        label: t('moduleAcquisition'),
        description: t('moduleAcquisitionDesc'),
        icon: <AcquisitionModuleIcon />,
        tone: 'indigo',
        items: acquisitionItems
      },
      {
        key: MODULE_DEVELOPMENT,
        label: t('moduleDevelopment'),
        description: t('moduleDevelopmentDesc'),
        icon: <DevelopmentModuleIcon />,
        tone: 'amber',
        items: developmentItems,
        // 有 AI入职 / AI教练 权限即可出现在模块切换（无对应应用时仍展示空态项）
        always: (allowAiOnboarding || allowTalentCoach) && appManagerEnabled
      }
    ];
    return defs.filter(item => item.always || (item.items && item.items.some(row => row.path))).map(({ always, items, ...rest }) => rest);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategyItems, managementItems, acquisitionItems, developmentItems, allowAiOnboarding, allowTalentCoach, appManagerEnabled, locale]);

  const relativePath = stripBasePath(location.pathname, baseUrl);
  const pathModule = useMemo(() => {
    const raw = resolveModuleFromPath(relativePath);
    // 非培训/入职类 /ext 路由（如从应用中心进入）不强制切到「人才发展」
    if (raw === MODULE_DEVELOPMENT) {
      const hit = developmentItems.some(item => item.path && (relativePath === item.path || relativePath.startsWith(`${item.path}/`)));
      return hit ? MODULE_DEVELOPMENT : null;
    }
    return raw;
  }, [relativePath, developmentItems]);

  const [activeModule, setActiveModule] = useState(() => {
    const fromPath = resolveModuleFromPath(stripBasePath(typeof window !== 'undefined' ? window.location.pathname : '', baseUrl));
    if (fromPath) {
      return fromPath;
    }
    return readStoredModule() || MODULE_STRATEGY;
  });

  // 仅在路由变化导致模块推断变化时同步；勿依赖 activeModule，否则用户手动切换会被当前 path 立刻拽回
  useEffect(() => {
    if (pathModule) {
      setActiveModule(pathModule);
      writeStoredModule(pathModule);
    }
  }, [pathModule]);

  useEffect(() => {
    if (!availableModules.some(item => item.key === activeModule) && availableModules[0]) {
      setActiveModule(availableModules[0].key);
      writeStoredModule(availableModules[0].key);
    }
  }, [availableModules, activeModule]);

  // /tenant 入口：按当前模块权限落地到第一可导航页（不再读首页设置）
  useEffect(() => {
    const isIndex = relativePath === '/' || relativePath === '';
    if (!isIndex) {
      return;
    }
    const landing = resolveLandingTarget({
      preferredModule: activeModule || readStoredModule(),
      availableModuleKeys: availableModules.map(item => item.key),
      moduleItemsMap,
      fallbackItems: globalMenus
    });
    if (!landing?.path) {
      return;
    }
    if (landing.moduleKey && landing.moduleKey !== activeModule) {
      setActiveModule(landing.moduleKey);
      writeStoredModule(landing.moduleKey);
    } else if (landing.moduleKey) {
      writeStoredModule(landing.moduleKey);
    }
    const prefix = (baseUrl || '').replace(/\/$/, '');
    navigate(`${prefix}${landing.path}`, { replace: true });
  }, [relativePath, activeModule, availableModules, moduleItemsMap, globalMenus, baseUrl, navigate]);

  const menuItems = useMemo(() => [...(moduleItemsMap[activeModule] || []), ...globalMenus], [moduleItemsMap, activeModule, globalMenus]);

  const handleModuleChange = key => {
    if (!MODULE_KEYS.includes(key) || key === activeModule) {
      return;
    }
    setActiveModule(key);
    writeStoredModule(key);
    const nextPath = firstNavigablePath(moduleItemsMap[key]);
    if (nextPath) {
      const prefix = (baseUrl || '').replace(/\/$/, '');
      navigate(`${prefix}${nextPath}`);
    }
  };

  return (
    <SystemLayout
      background={'linear-gradient(180deg, #E8DCDF, #E1D1E3, #DED7EF, #D5E0F1)'}
      logo={layoutLogo(Image, tenant?.logo)}
      userInfo={{
        ...tenantUserInfo,
        avatar: layoutAvatar(Image, tenantUserInfo?.avatar, { gender: tenantUserInfo?.gender }),
        extra: (
          <div style={{ paddingTop: '8px' }} onClick={stopProfileTrigger} onKeyDown={stopProfileTrigger}>
            <Language colorful={false} />
          </div>
        )
      }}
      menuHeader={({ menuOpen, userCard }) => (
        <div className={menuOpen ? moduleSwitcherStyle.headerStack : `${moduleSwitcherStyle.headerStack} ${moduleSwitcherStyle.headerStackCollapsed}`}>
          <ProfileTrigger menuOpen={menuOpen}>{userCard}</ProfileTrigger>
          <ModuleSwitcher menuOpen={menuOpen} modules={availableModules} activeKey={activeModule} onChange={handleModuleChange} currentHint={t('moduleCurrentHint')} switchCaption={t('moduleSwitchCaption')} />
        </div>
      )}
      menu={{
        base: baseUrl,
        items: menuItems
      }}
    >
      {children}
    </SystemLayout>
  );
};

export default Layout;
