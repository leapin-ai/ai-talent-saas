import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useLocation, useNavigate } from 'react-router-dom';
import { Modal, message } from 'antd';
import withLocale from './withLocale';
import getColumns from './getColumns';
import BaseFormInner from './PositionForm';
import InsightBanner from './InsightBanner';
import WorkforceKpi from './WorkforceKpi';
import WorkforceAiMix from './WorkforceAiMix';
import { createPositionListCardsRender } from './PositionListCards';
import useStartReadiness from './useStartReadiness';
import { TENANT_ADMIN_PERMISSIONS } from '@components/TenantAdmin/constants';
import { TENANT_ROUTE, tenantHref } from '@components/TenantAdmin/tenantRoutes';
import useShareReport from '@components/ShareReport/useShareReport';
import { FormatMessage as ShareReportMessage } from '@components/ShareReport/withLocale';
import useTablePaginationSearchParams from '../../commons/useTablePaginationSearchParams';
import openMarketPositionForm from './openMarketPositionForm';
import style from './style.module.scss';

/** SuperSelect 筛选项认 {value,label}；组织接口多为 {id,name} */
const toFilterSelectApi = api => {
  if (!api) {
    return null;
  }
  const originTransformData = api.transformData;
  return Object.assign({}, api, {
    transformData: data => {
      const transformed = originTransformData ? originTransformData(data) : data;
      if (!transformed) {
        return transformed;
      }
      const pageData = transformed.pageData || transformed.list || (Array.isArray(transformed) ? transformed : []);
      const next = Object.assign({}, typeof transformed === 'object' && !Array.isArray(transformed) ? transformed : {});
      next.pageData = pageData.map(item =>
        Object.assign({}, item, {
          value: item.id != null ? item.id : item.value,
          label: item.name != null ? item.name : item.label
        })
      );
      return next;
    }
  });
};

const Position = createWithRemoteLoader({
  modules: ['components-admin:BizUnit', 'components-core:Global@usePreset', 'components-core:Filter', 'components-core:Permissions@usePermissionsPass', 'components-core:TablePage@Table', 'components-core:FormInfo@useFormModal']
})(
  withLocale(({ remoteModules, apis, baseUrl = '', onDetail, onCreate, onEdit, withInsightBanner, listMode, children, ...props }) => {
    const [BizUnit, usePreset, Filter, usePermissionsPass, Table, useFormModal] = remoteModules;
    const { SuperSelectFilterItem } = Filter.fields;
    const singleSelectInterceptor = Filter.filterInterceptors?.singleSelect || Filter.singleSelectInterceptor;
    const { formatMessage } = useIntl();
    const paginationSearchParams = useTablePaginationSearchParams();
    const { ajax, apis: presetApis } = usePreset();
    const formModal = useFormModal();
    const location = useLocation();
    const navigate = useNavigate();
    const [filterValue, setFilterValue] = useState([]);
    const [activeKpi, setActiveKpi] = useState(null);
    const [listKey, setListKey] = useState(0);
    const autoStartHandled = useRef(false);
    const isMarket = listMode === 'market';
    const orgListApi = apis.orgList || presetApis?.tenant?.orgList;
    const orgFilterApi = useMemo(() => toFilterSelectApi(orgListApi), [orgListApi]);

    const mapFilterValue = useCallback(
      (value, getFilterValue) => ({
        filter: Object.assign({}, getFilterValue(value), !isMarket && activeKpi ? { kpi: activeKpi } : {})
      }),
      [activeKpi, isMarket]
    );

    const selectKpi = useCallback(key => {
      setActiveKpi(prev => (prev === key ? null : key));
      setFilterValue([]);
      setListKey(value => value + 1);
    }, []);

    /** 点击负责人：跳转员工列表并按 id 筛选 */
    const onOpenLeaderEmployee = useCallback(
      ({ id }) => {
        if (id == null || id === '') {
          return;
        }
        const employeePath = isMarket ? TENANT_ROUTE.general.employee : TENANT_ROUTE.strategy.employee;
        const query = new URLSearchParams({ id: String(id) });
        navigate(`${tenantHref(baseUrl, employeePath)}?${query.toString()}`);
      },
      [baseUrl, isMarket, navigate]
    );

    // listMode=market 仅表示市场风格 UI；权限走通用岗位（兼容旧市场码）
    const canCreate = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.positionCreate, ...TENANT_ADMIN_PERMISSIONS.marketPositionCreate] : TENANT_ADMIN_PERMISSIONS.positionCreate
    });
    const canEdit = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.positionEdit, ...TENANT_ADMIN_PERMISSIONS.marketPositionEdit] : TENANT_ADMIN_PERMISSIONS.positionEdit
    });
    const canPublish = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.positionPublish, ...TENANT_ADMIN_PERMISSIONS.marketPositionPublish] : TENANT_ADMIN_PERMISSIONS.positionPublish
    });
    const canRemove = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.positionRemove, ...TENANT_ADMIN_PERMISSIONS.marketPositionRemove] : TENANT_ADMIN_PERMISSIONS.positionRemove
    });
    const canInvite = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.positionInvite });
    const canShare = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.positionShare });
    const allowInviteActions = !isMarket && canInvite;
    const allowShareActions = !isMarket && canShare;
    const [pageList, setPageList] = useState([]);
    const listTableRef = useRef(null);
    const { sortRender, mobileSortToolbar } = Table.useSort({
      onSortChange: nextSort => {
        // BizUnit 列表是 GET，pagination.paramsType 为 params；写到 data 不会进入查询
        listTableRef.current?.current?.reload?.({
          params: {
            currentPage: 1,
            sort: nextSort && nextSort.length ? nextSort : null
          }
        });
      }
    });
    const { selectedRows, getRowSelection } = Table.useSelectedRow({ rowKey: 'id' });
    const openShareReport = useShareReport({ kind: 'position', useFormModal, usePreset, getName: item => item.name || '' });
    const openStartReadiness = useStartReadiness({
      formModal,
      ajax,
      apis,
      orgListApi: apis.orgList || presetApis?.tenant?.orgList,
      userListApi: apis.userList || presetApis?.talentSaas?.tenant?.userList
    });

    // 添加岗位成功后带 state 回列表，自动打开启动表单（仅战略列表）
    useEffect(() => {
      const startId = location.state?.startReadinessId;
      if (!startId || autoStartHandled.current || !allowInviteActions) {
        return;
      }
      const fromState = location.state?.startReadinessPosition;
      const fromList = pageList.find(item => String(item.id) === String(startId));
      const position = fromState?.id ? fromState : fromList;
      if (!position) {
        return;
      }
      autoStartHandled.current = true;
      openStartReadiness({
        position,
        mode: 'start',
        onSuccess: () => setListKey(key => key + 1)
      });
      navigate(`${location.pathname}${location.search}`, { replace: true, state: {} });
    }, [allowInviteActions, location.pathname, location.search, location.state, navigate, openStartReadiness, pageList]);

    const handleSetStatus = (id, status, onSuccess) => {
      const isPublish = status === 'published';
      Modal.confirm({
        title: isPublish ? formatMessage({ id: 'position.publishConfirm' }) : formatMessage({ id: 'position.unpublishConfirm' }),
        onOk: () => {
          return ajax({
            url: apis.setStatus.url,
            method: apis.setStatus.method,
            data: { id, status }
          }).then(({ data: res }) => {
            if (res.code === 0) {
              message.success(isPublish ? formatMessage({ id: 'action.publishSuccess' }) : formatMessage({ id: 'action.unpublishSuccess' }));
              onSuccess && onSuccess();
            }
          });
        }
      });
    };

    const reloadList = () => setListKey(key => key + 1);

    const runBatchSetStatus = (rows, status) => {
      const isPublish = status === 'published';
      const targets = (rows || []).filter(item => (isPublish ? item?.status !== 'published' : item?.status === 'published'));
      if (!targets.length) {
        message.info(formatMessage({ id: isPublish ? 'position.batchPublishNone' : 'position.batchUnpublishNone' }));
        return;
      }
      Modal.confirm({
        title: formatMessage({ id: isPublish ? 'position.batchPublishConfirm' : 'position.batchUnpublishConfirm' }, { count: targets.length }),
        onOk: async () => {
          for (const item of targets) {
            const { data: res } = await ajax({
              url: apis.setStatus.url,
              method: apis.setStatus.method,
              data: { id: item.id, status }
            });
            if (res.code !== 0) {
              reloadList();
              return;
            }
          }
          message.success(formatMessage({ id: isPublish ? 'action.publishSuccess' : 'action.unpublishSuccess' }));
          reloadList();
        }
      });
    };

    const openMarketForm = record =>
      openMarketPositionForm({
        formModal,
        ajax,
        apis,
        formatMessage,
        record,
        onSuccess: reloadList
      });

    const getActionList = ({ data, onSuccess, ...actionProps }) => {
      const actions = [];
      if (canEdit) {
        actions.push({
          ...actionProps,
          data,
          onSuccess,
          children: formatMessage({ id: 'action.edit' }),
          onClick: () => {
            if (isMarket) {
              openMarketForm(data);
              return;
            }
            if (typeof onEdit === 'function') {
              onEdit({ data });
            }
          }
        });
      }
      if (canPublish) {
        if (data.status === 'published') {
          actions.push({
            ...actionProps,
            data,
            onSuccess,
            children: formatMessage({ id: 'action.unpublish' }),
            onClick: () => handleSetStatus(data.id, 'draft', onSuccess)
          });
        } else {
          actions.push({
            ...actionProps,
            data,
            onSuccess,
            children: formatMessage({ id: 'action.publish' }),
            onClick: () => handleSetStatus(data.id, 'published', onSuccess)
          });
        }
      }
      // 启动 / 岗位重建：共用 positionInvite；表单同 Admin 新建流程（锁定当前岗位）；市场列表不展示
      if (allowInviteActions) {
        const assessmentStatus = data.assessmentStatus || 'pending';
        if (assessmentStatus === 'pending') {
          actions.push({
            ...actionProps,
            data,
            onSuccess,
            children: formatMessage({ id: 'position.readinessStart' }),
            onClick: () =>
              openStartReadiness({
                position: data,
                mode: 'start',
                onSuccess: () => {
                  onSuccess?.();
                  setListKey(key => key + 1);
                }
              })
          });
        }
        if (assessmentStatus === 'interviews_in_progress') {
          actions.push({
            ...actionProps,
            data,
            onSuccess,
            children: formatMessage({ id: 'position.readinessCancel' }),
            onClick: () => {
              Modal.confirm({
                title: formatMessage({ id: 'position.readinessCancelConfirm' }, { name: data.name || '' }),
                onOk: async () => {
                  const { data: res } = await ajax(
                    Object.assign({}, apis.cancelReadiness, {
                      data: { positionId: String(data.id) }
                    })
                  );
                  if (res.code !== 0) {
                    return Promise.reject(new Error(res.msg || 'cancel failed'));
                  }
                  message.success(formatMessage({ id: 'position.readinessCancelSuccess' }));
                  onSuccess?.();
                  setListKey(key => key + 1);
                }
              });
            }
          });
        }
        // 已完成 / 失败：岗位重建（失败流程已 canceled，可直接新建）
        if (assessmentStatus === 'completed' || assessmentStatus === 'error') {
          actions.push({
            ...actionProps,
            data,
            onSuccess,
            children: formatMessage({ id: 'position.readinessRebuild' }),
            onClick: () =>
              openStartReadiness({
                position: data,
                mode: 'rebuild',
                onSuccess: () => {
                  onSuccess?.();
                  setListKey(key => key + 1);
                }
              })
          });
        }
      }
      // 删除必须在操作列最后
      if (canRemove) {
        actions.push({ name: 'remove' });
      }
      return actions;
    };

    const applyHighChangeFilter = useCallback(() => {
      setActiveKpi(null);
      setFilterValue([
        {
          name: 'changeMagnitude',
          label: formatMessage({ id: 'position.changeMagnitude' }),
          value: {
            label: formatMessage({ id: 'position.changeMagnitude.high' }),
            value: 'high'
          }
        }
      ]);
      // TablePage 受控 filter.value 变更不会触发 reload；remount 后按首包种子重新拉列表
      setListKey(key => key + 1);
    }, [formatMessage]);

    // 列表侧禁用弹框创建/编辑；表单走独立页面。发布走自定义按钮，勿用 BizUnit 默认 open/close
    const listApis = Object.assign({}, apis, {
      create: null,
      save: null,
      setStatus: null,
      remove: canRemove ? apis.remove : null
    });

    const showInsight = !isMarket && withInsightBanner;
    const insightBanner = showInsight ? <InsightBanner apis={apis} onReview={applyHighChangeFilter} /> : null;
    const workforceKpi = showInsight ? <WorkforceKpi apis={apis} activeKey={activeKpi} onSelect={selectKpi} /> : null;
    const workforceAiMix = showInsight ? <WorkforceAiMix apis={apis} baseUrl={baseUrl} /> : null;

    const renderCard = useMemo(() => createPositionListCardsRender({ onDetail, formatMessage }), [onDetail, formatMessage]);
    const renderMobile = renderCard;

    const strategyFilterList = [
      {
        type: SuperSelectFilterItem,
        props: {
          name: 'changeMagnitude',
          label: formatMessage({ id: 'position.changeMagnitude' }),
          single: true,
          options: [
            { label: formatMessage({ id: 'position.changeMagnitude.low' }), value: 'low' },
            { label: formatMessage({ id: 'position.changeMagnitude.medium' }), value: 'medium' },
            { label: formatMessage({ id: 'position.changeMagnitude.high' }), value: 'high' }
          ]
        }
      },
      {
        type: SuperSelectFilterItem,
        props: {
          name: 'listStatus',
          label: formatMessage({ id: 'position.listStatus' }),
          single: true,
          options: [
            { label: formatMessage({ id: 'position.listStatus.unassessed' }), value: 'unassessed' },
            { label: formatMessage({ id: 'position.listStatus.assessing' }), value: 'assess' },
            { label: formatMessage({ id: 'position.listStatus.complete' }), value: 'complete' },
            { label: formatMessage({ id: 'position.listStatus.published' }), value: 'publish' }
          ]
        }
      },
      {
        type: SuperSelectFilterItem,
        props: Object.assign(
          {
            name: 'tenantOrgId',
            label: formatMessage({ id: 'position.filterDepartment' }),
            single: true,
            api: orgFilterApi
          },
          singleSelectInterceptor ? { interceptor: singleSelectInterceptor } : {}
        )
      }
    ];

    const marketFilterList = [
      {
        type: SuperSelectFilterItem,
        props: {
          name: 'status',
          label: formatMessage({ id: 'position.status' }),
          single: true,
          options: [
            { label: formatMessage({ id: 'positionStatus.draft' }), value: 'draft' },
            { label: formatMessage({ id: 'positionStatus.published' }), value: 'published' }
          ]
        }
      },
      {
        type: SuperSelectFilterItem,
        props: Object.assign(
          {
            name: 'tenantOrgId',
            label: formatMessage({ id: 'position.filterDepartment' }),
            single: true,
            api: orgFilterApi
          },
          singleSelectInterceptor ? { interceptor: singleSelectInterceptor } : {}
        )
      }
    ];

    return (
      <BizUnit
        {...props}
        isNext
        apis={listApis}
        getColumns={() =>
          getColumns({
            onDetail,
            onOpenLeaderEmployee,
            formatMessage,
            listMode
          })
        }
        getFormInner={({ apis: formApis }) => <BaseFormInner apis={formApis} />}
        getActionList={getActionList}
        name="position"
        filter={{
          value: filterValue,
          onChange: setFilterValue,
          list: isMarket ? marketFilterList : strategyFilterList
        }}
        options={{
          bizName: formatMessage({ id: 'position.bizName' }),
          keywordFilterLabel: formatMessage({ id: 'position.keywordFilterLabel' }),
          mapFilterValue,
          tableProps: {
            renderCard,
            renderMobile,
            rowClassName: record => (!isMarket && record?.assessmentStatus === 'error' ? style.assessmentErrorRow : undefined),
            ...(canPublish || allowShareActions
              ? {
                  rowKey: 'id',
                  rowSelection: getRowSelection(pageList),
                  selectedRows,
                  batchActions: [
                    ...(canPublish
                      ? [
                          {
                            key: 'publish',
                            label: formatMessage({ id: 'action.publish' }),
                            onClick: ({ selectedRows: rows }) => runBatchSetStatus(rows, 'published')
                          },
                          {
                            key: 'unpublish',
                            label: formatMessage({ id: 'action.unpublish' }),
                            onClick: ({ selectedRows: rows }) => runBatchSetStatus(rows, 'draft')
                          }
                        ]
                      : []),
                    ...(allowShareActions
                      ? [
                          {
                            key: 'share-report',
                            label: <ShareReportMessage id="shareReport.action" />,
                            onClick: () => openShareReport(selectedRows)
                          }
                        ]
                      : [])
                  ]
                }
              : {}),
            dataFormat: data => {
              const orgEnums = Array.isArray(data?.orgEnums) ? data.orgEnums : [];
              const pageData = Array.isArray(data?.pageData) ? data.pageData : [];
              const list = pageData.map(item => {
                const org = orgEnums.find(target => String(target.value) === String(item.tenantOrgId));
                return Object.assign({}, item, {
                  departmentName: org?.description || '-'
                });
              });
              queueMicrotask(() => setPageList(list));
              return {
                list,
                total: data?.totalCount ?? data?.total ?? 0,
                orgEnums
              };
            },
            pagination: {
              searchParams: paginationSearchParams.searchParams,
              setSearchParams: paginationSearchParams.setSearchParams
            },
            sortRender,
            mobileSortToolbar,
            buttonGroup: {
              list: canCreate
                ? [
                    {
                      type: 'primary',
                      children: formatMessage({ id: 'position.create' }),
                      onClick: () => {
                        if (isMarket) {
                          openMarketForm(null);
                          return;
                        }
                        if (typeof onCreate === 'function') {
                          onCreate();
                        }
                      }
                    }
                  ]
                : []
            }
          },
          saveData: (data, { fetchOptions }) => {
            const org = fetchOptions?.data?.orgEnums?.find(item => item.value === data.tenantOrgId);
            return Object.assign({}, data, {
              // 组织已删时按未设置处理，避免带失效 id 提交报错
              tenantOrgId: org ? { name: org.description, id: org.value } : null
            });
          }
        }}
      >
        {typeof children === 'function'
          ? renderProps => {
              listTableRef.current = renderProps.tableOptions?.ref || null;
              return children({ ...renderProps, insightBanner, workforceKpi, workforceAiMix, listKey });
            }
          : children}
      </BizUnit>
    );
  })
);

export default Position;
