import { useEffect, useState } from 'react';
import { Button, Empty, Spin, Tabs } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import withLocale from '../withLocale';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { useLocation, useMatch, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Page } from '@kne/system-layout';
import { useIsMobile } from '@kne/responsive-utils';
import { TENANT_ADMIN_PERMISSIONS } from '@components/TenantAdmin/constants';
import ReportGuideLink from '../../../commons/ReportGuideLink';
import openMarketPositionForm from '../openMarketPositionForm';
import AnalyzeTalent from './AnalyzeTalent';
import RoleInsights from './RoleInsights';
import RoleOrgRedesign from './RoleOrgRedesign';
import PositionInfoPanel from './PositionInfoPanel';
import style from './style.module.scss';

const DETAIL_TAB_KEYS = ['insights', 'analyze', 'org', 'role'];
const DEFAULT_DETAIL_TAB = 'insights';

const isManagerParticipated = status => status === 'done' || status === 'ended';

/** splat 布局下 useParams().id 偶发丢失时，用完整 pathname 再解析一次 */
const resolvePositionId = ({ paramId, pathname, baseUrl = '' }) => {
  if (paramId) {
    return String(paramId);
  }
  const base = String(baseUrl).replace(/\/$/, '');
  const path = String(pathname || '');
  for (const segment of ['/management/market/position/', '/general/position/', '/strategy/position/', '/market/position/', '/position/']) {
    const prefix = `${base}${segment}`;
    if (path.startsWith(prefix)) {
      const candidate = path.slice(prefix.length).split('/')[0];
      if (candidate && candidate !== 'create') {
        return candidate;
      }
    }
  }
  const segments = path.split('/').filter(Boolean);
  const positionIndex = segments.lastIndexOf('position');
  const candidate = positionIndex >= 0 ? segments[positionIndex + 1] : '';
  if (!candidate || candidate === 'create') {
    return undefined;
  }
  return candidate;
};

const Detail = createWithRemoteLoader({
  modules: ['components-core:Permissions@usePermissionsPass', 'components-core:Global@usePreset', 'components-core:FormInfo@useFormModal']
})(
  withLocale(({ remoteModules, baseUrl = '', apis, listMode, listPath, children }) => {
    const [usePermissionsPass, usePreset, useFormModal] = remoteModules;
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const { ajax } = usePreset();
    const formModal = useFormModal();
    const isMarket = listMode === 'market';
    const isMobile = useIsMobile();
    const resolvedListPath = String(listPath || (isMarket ? '/general/position' : '/strategy/position')).replace(/\/$/, '');
    const canEdit = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.positionEdit, ...TENANT_ADMIN_PERMISSIONS.marketPositionEdit] : TENANT_ADMIN_PERMISSIONS.positionManagement
    });
    const { id: paramId } = useParams();
    const detailMatch = useMatch({
      path: `${String(baseUrl).replace(/\/$/, '')}${resolvedListPath}/:id`,
      end: true
    });
    const id = resolvePositionId({ paramId: paramId || detailMatch?.params?.id, pathname, baseUrl });
    const tabFromUrl = searchParams.get('tab');
    const activeTab = DETAIL_TAB_KEYS.includes(tabFromUrl) ? tabFromUrl : DEFAULT_DETAIL_TAB;
    const pageTitleFallback = formatMessage({ id: 'position.bizName' });

    const onTabChange = key => {
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev);
          if (DETAIL_TAB_KEYS.includes(key) && key !== DEFAULT_DETAIL_TAB) {
            next.set('tab', key);
          } else {
            next.delete('tab');
          }
          return next;
        },
        { replace: true }
      );
    };

    const renderShell = ({ title = pageTitleFallback, extra = null, noPadding = false, content }) => {
      if (typeof children === 'function') {
        return children({ title, extra, noPadding, children: content });
      }
      return (
        <Page title={title} extra={extra} noPadding={noPadding}>
          {noPadding ? ({ className, render }) => render({ className, children: content }) : content}
        </Page>
      );
    };

    const statusContent = content => <div className={style['detail-status']}>{content}</div>;
    const { data, error, reload } = useFetch({
      ...apis.detail,
      params: { id },
      cache: false,
      auto: Boolean(id)
    });
    // undefined=未回；null=无经理；object=组织树 leader
    const [roleManager, setRoleManager] = useState(undefined);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!apis?.employeeList || !id || listMode === 'market') {
          if (!cancelled) {
            setRoleManager(undefined);
          }
          return;
        }
        try {
          const { data: resData } = await ajax(
            Object.assign({}, apis.employeeList, {
              params: {
                positionId: String(id),
                currentPage: 1,
                perPage: 1,
                filter: { withTalentAnalysis: true }
              }
            })
          );
          if (cancelled) {
            return;
          }
          if (resData?.code === 0 && Object.prototype.hasOwnProperty.call(resData.data?.talentMetrics || {}, 'roleManager')) {
            setRoleManager(resData.data.talentMetrics.roleManager || null);
          } else {
            setRoleManager(null);
          }
        } catch (e) {
          if (!cancelled) {
            setRoleManager(null);
          }
        }
      };
      setRoleManager(undefined);
      load();
      return () => {
        cancelled = true;
      };
    }, [ajax, apis?.employeeList, id, listMode]);

    if (!id) {
      return renderShell({
        content: statusContent(<Empty description={formatMessage({ id: 'position.detailMissing' })} />)
      });
    }

    if (error) {
      return renderShell({
        content: statusContent(<Empty description={formatMessage({ id: 'position.detailLoadError' })} />)
      });
    }

    if (!data) {
      return renderShell({
        content: statusContent(<Spin />)
      });
    }

    const openEdit = () => {
      if (isMarket) {
        openMarketPositionForm({
          formModal,
          ajax,
          apis,
          formatMessage,
          record: data,
          onSuccess: () => reload?.()
        });
        return;
      }
      navigate(`${String(baseUrl).replace(/\/$/, '')}${resolvedListPath}/${data.id}/edit`);
    };

    const editExtra = canEdit ? (
      <Button type={isMarket ? 'primary' : 'link'} className={isMarket ? undefined : style['edit-btn']} icon={<EditOutlined />} onClick={openEdit}>
        {formatMessage({ id: 'action.edit' })}
      </Button>
    ) : null;

    if (isMarket) {
      return renderShell({
        title: data.name,
        extra: editExtra,
        content: <PositionInfoPanel data={data} />
      });
    }

    const tabs = (
      <Tabs
        activeKey={activeTab}
        onChange={onTabChange}
        tabBarExtraContent={activeTab === 'insights' ? <ReportGuideLink type="position" /> : null}
        items={[
          {
            key: 'insights',
            label: formatMessage({ id: 'position.tabRoleInsights' }),
            children: <RoleInsights apis={apis} position={data} onOpenTalent={() => onTabChange('analyze')} />
          },
          {
            key: 'analyze',
            label: formatMessage({ id: 'position.tabAnalyzeTalent' }),
            children: <AnalyzeTalent baseUrl={baseUrl} position={data} employeeListApi={apis.employeeList} />
          },
          {
            key: 'org',
            label: formatMessage({ id: 'position.tabOrgRedesign' }),
            children: (
              <RoleOrgRedesign positionId={data.id} positionName={data.name} similarityEdgesApi={apis.similarityEdges} />
            )
          },
          {
            key: 'role',
            label: formatMessage({ id: 'position.tabRoleDetails' }),
            children: <PositionInfoPanel data={data} extra={editExtra} />
          }
        ]}
      />
    );

    // 徽标与经理：桌面跟在标题后面；移动端标题栏放不下，挪到内容第一行
    const titleMeta = (
      <>
        <span className={style.badge}>{formatMessage({ id: 'position.futureRoleBadge' })}</span>
        {roleManager !== undefined ? (
          <span className={style['title-manager']} aria-label={formatMessage({ id: 'position.talentLineManager' })}>
            <span className={style['title-manager-label']}>{formatMessage({ id: 'position.talentLineManager' })}</span>
            {roleManager ? (
              <>
                <span className={style['title-manager-name']}>{roleManager.name}</span>
                <span
                  className={`${style['title-manager-status']} ${
                    isManagerParticipated(roleManager.status) ? style['title-manager-done'] : style['title-manager-pending']
                  }`}
                >
                  {formatMessage({
                    id: isManagerParticipated(roleManager.status) ? 'position.talentManagerDone' : 'position.talentManagerPending'
                  })}
                </span>
              </>
            ) : (
              <span className={style['title-manager-empty']}>{formatMessage({ id: 'position.talentManagerEmpty' })}</span>
            )}
          </span>
        ) : null}
      </>
    );

    const pageTitle = (
      <span className={style['title-with-badge']}>
        <span className={style['title-text']}>{data.name}</span>
        {isMobile ? null : titleMeta}
      </span>
    );

    return renderShell({
      title: pageTitle,
      content: isMobile ? (
        <>
          <div className={style['title-meta-row']}>{titleMeta}</div>
          {tabs}
        </>
      ) : (
        tabs
      )
    });
  })
);

export default Detail;
