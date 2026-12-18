import { useCallback, useMemo, useRef, useState } from 'react';
import { Button } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useLocation, useNavigate } from 'react-router-dom';
import withLocale from './withLocale';
import getColumns from './getColumns';
import BaseFormInner from './EmployeeForm/BaseFormInner';
import PeopleReadinessPortfolio from './PeopleReadinessPortfolio';
import EmployeeImportModal from './EmployeeImportModal';
import { LinkUserAction, UnlinkUserAction, ViewUserAction } from './Actions';
import { TENANT_ADMIN_PERMISSIONS } from '@components/TenantAdmin/constants';
import useShareReport from '@components/ShareReport/useShareReport';
import { FormatMessage as ShareReportMessage } from '@components/ShareReport/withLocale';
import useTablePaginationSearchParams from '../../commons/useTablePaginationSearchParams';
import { registerTablePageMessages } from '../../locale/registerRemoteMessages';

const mapFilterValue = (value, getFilterValue, { withTalentAnalysis } = {}) => ({
  filter: Object.assign({}, getFilterValue(value), withTalentAnalysis ? { withTalentAnalysis: true } : {})
});

/** URL ?id= → InputFilterItem 受控值（{ label, value }）；受控 filter 时 TablePage 只把 URL 合进请求、不回写 Tag */
const seedIdFilterFromSearch = search => {
  const id = new URLSearchParams(search || '').get('id');
  if (!id) {
    return [];
  }
  return [
    {
      name: 'id',
      label: 'ID',
      value: { label: id, value: id }
    }
  ];
};

/** SuperSelect 筛选项认 {value,label}；组织/岗位接口多为 {id,name} */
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

const PEOPLE_PROGRESS_KEYS = ['ready', 'updating', 'in_progress', 'submitted', 'not_started'];

const Employee = createWithRemoteLoader({
  modules: [
    'components-admin:BizUnit',
    'components-core:Filter',
    'components-core:FormInfo@fields.AddressSelect',
    'components-core:Permissions@usePermissionsPass',
    'components-core:TablePage@Table',
    'components-core:FormInfo@useFormModal',
    'components-core:Global@usePreset',
    'components-core:Image.Avatar'
  ]
})(
  withLocale(({ remoteModules, baseUrl, apis, onDetail, onPositionDetail, withPeopleReadiness, listMode, children, ...props }) => {
    const [BizUnit, Filter, AddressSelect, usePermissionsPass, Table, useFormModal, usePreset, Avatar] = remoteModules;
    // 远程 table-page 语言包在 chunk 求值时注册；此处后写覆盖 Action 列 / 批量按钮文案
    registerTablePageMessages();
    const AddressEnum = AddressSelect.AddressEnum || AddressSelect.Enum;
    const { InputFilterItem, SuperSelectFilterItem } = Filter.fields;
    const singleSelectInterceptor = Filter.filterInterceptors?.singleSelect || Filter.singleSelectInterceptor;
    const { formatMessage } = useIntl();
    const location = useLocation();
    const navigate = useNavigate();
    const paginationSearchParams = useTablePaginationSearchParams();
    const isMarket = listMode === 'market';
    // listMode=market 仅表示市场风格 UI；权限走通用员工（兼容旧市场码）
    const canCreate = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.employeeCreate, ...TENANT_ADMIN_PERMISSIONS.marketEmployeeCreate] : TENANT_ADMIN_PERMISSIONS.employeeCreate
    });
    const canEdit = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.employeeEdit, ...TENANT_ADMIN_PERMISSIONS.marketEmployeeEdit] : TENANT_ADMIN_PERMISSIONS.employeeEdit
    });
    const canRemove = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.employeeRemove, ...TENANT_ADMIN_PERMISSIONS.marketEmployeeRemove] : TENANT_ADMIN_PERMISSIONS.employeeRemove
    });
    const canLinkUser = usePermissionsPass({
      request: isMarket ? [...TENANT_ADMIN_PERMISSIONS.employeeLinkUser, ...TENANT_ADMIN_PERMISSIONS.marketEmployeeLinkUser] : TENANT_ADMIN_PERMISSIONS.employeeLinkUser
    });
    const canViewUser = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.userManagement });
    const canShare = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.employeeShare });
    const allowShareActions = !isMarket && canShare;
    const [pageList, setPageList] = useState([]);
    const listTableRef = useRef(null);
    const { sortRender, mobileSortToolbar } = Table.useSort({
      onSortChange: nextSort => {
        if (!withPeopleReadiness) {
          return;
        }
        // BizUnit 列表是 GET，pagination.paramsType 为 params；写到 data 不会进入查询
        listTableRef.current?.current?.reload?.({
          params: {
            currentPage: 1,
            sort: nextSort && nextSort.length ? nextSort : null
          }
        });
      }
    });
    const [listKey, setListKey] = useState(0);
    const [filterValue, setFilterValue] = useState(() => seedIdFilterFromSearch(location.search));
    const [importOpen, setImportOpen] = useState(false);
    const { selectedRows, getRowSelection } = Table.useSelectedRow({ rowKey: 'id' });
    const openShareReport = useShareReport({ kind: 'employee', useFormModal, usePreset, getName: item => item.name || item.nameEn || '' });

    /** 点击汇报对象：把对方员工 id 写入 ID 筛选项（不是按汇报对象字段筛）并 remount */
    const onFilterByManagerId = useCallback(
      ({ id }) => {
        if (id == null || id === '') {
          return;
        }
        const nextId = String(id);
        // InputFilterItem 的 value 须为 { label, value }，Tag 只渲染 value.label
        setFilterValue([
          {
            name: 'id',
            label: 'ID',
            value: { label: nextId, value: nextId }
          }
        ]);
        const params = new URLSearchParams(location.search);
        params.set('id', nextId);
        navigate(`${location.pathname}?${params.toString()}`, { replace: true });
        setListKey(key => key + 1);
      },
      [location.pathname, location.search, navigate]
    );

    const orgFilterApi = useMemo(() => toFilterSelectApi(apis.orgList), [apis.orgList]);
    const positionFilterApi = useMemo(() => toFilterSelectApi(apis.positionList), [apis.positionList]);

    const listApis = Object.assign({}, apis, {
      create: canCreate ? apis.create : null,
      save: canEdit ? apis.save : null,
      remove: canRemove ? apis.remove : null,
      list: withPeopleReadiness
        ? Object.assign({}, apis.list, {
            params: Object.assign({}, apis.list?.params, {
              filter: Object.assign({}, apis.list?.params?.filter, { withTalentAnalysis: true })
            })
          })
        : apis.list
    });

    const peopleReadinessFilterList = [
      { type: InputFilterItem, props: { name: 'id', label: 'ID' } },
      {
        type: SuperSelectFilterItem,
        props: Object.assign(
          {
            name: 'tenantOrgId',
            label: formatMessage({ id: 'employee.department' }),
            single: true,
            api: orgFilterApi
          },
          singleSelectInterceptor ? { interceptor: singleSelectInterceptor } : {}
        )
      },
      {
        type: SuperSelectFilterItem,
        props: Object.assign(
          {
            name: 'position',
            label: formatMessage({ id: 'employee.position' }),
            single: true,
            api: positionFilterApi
          },
          singleSelectInterceptor ? { interceptor: singleSelectInterceptor } : {}
        )
      },
      {
        type: SuperSelectFilterItem,
        props: {
          name: 'listProgress',
          label: formatMessage({ id: 'employee.peopleReadiness.col.progress' }),
          single: true,
          options: PEOPLE_PROGRESS_KEYS.map(value => ({
            value,
            label: formatMessage({ id: `employee.peopleReadiness.listProgress.${value}` })
          }))
        }
      }
    ];

    const defaultFilterList = [
      { type: InputFilterItem, props: { name: 'id', label: 'ID' } },
      {
        type: SuperSelectFilterItem,
        props: {
          name: 'status',
          label: formatMessage({ id: 'employee.status' }),
          single: true,
          options: [
            { label: formatMessage({ id: 'employeeStatus.ACTIVE' }), value: 'ACTIVE' },
            { label: formatMessage({ id: 'employeeStatus.RESIGN' }), value: 'RESIGN' },
            { label: formatMessage({ id: 'employeeStatus.STOP_SALARY' }), value: 'STOP_SALARY' },
            { label: formatMessage({ id: 'employeeStatus.RETIRE' }), value: 'RETIRE' },
            { label: formatMessage({ id: 'employeeStatus.INTERN' }), value: 'INTERN' },
            { label: formatMessage({ id: 'employeeStatus.PRE_EMPLOYEE' }), value: 'PRE_EMPLOYEE' }
          ]
        }
      },
      {
        type: SuperSelectFilterItem,
        props: {
          name: 'gender',
          label: formatMessage({ id: 'employee.gender' }),
          single: true,
          options: [
            { label: formatMessage({ id: 'gender.M' }), value: 'M' },
            { label: formatMessage({ id: 'gender.F' }), value: 'F' }
          ]
        }
      }
    ];

    const getActionList = ({ data, ...actionProps }) => {
      const actions = [];
      if (data.tenantUserId) {
        if (canViewUser) {
          actions.push({
            ...actionProps,
            data,
            baseUrl,
            children: '查看用户',
            buttonComponent: ViewUserAction
          });
        }
        if (canLinkUser) {
          actions.push({
            ...actionProps,
            data,
            apis,
            buttonComponent: UnlinkUserAction
          });
        }
      } else if (canLinkUser) {
        actions.push({
          ...actionProps,
          data,
          apis,
          buttonComponent: LinkUserAction
        });
      }
      return actions;
    };

    return (
      <>
        <BizUnit
          {...props}
          key={listKey}
          isNext
          apis={listApis}
          titleExtra={
            canCreate ? (
              <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
                {formatMessage({ id: 'employee.import.action' })}
              </Button>
            ) : null
          }
          getColumns={() =>
            getColumns({
              onDetail,
              onPositionDetail,
              onFilterByManagerId,
              formatMessage,
              withPeopleReadiness,
              listMode,
              Avatar,
              addressRender: value => <AddressEnum name={value} />
            })
          }
          getFormInner={({ apis: formApis, action }) => <BaseFormInner apis={formApis} action={action} />}
          getActionList={getActionList}
          name="employee"
          searchParamsValue={[{ name: 'id', label: 'ID' }]}
          filter={{
            value: filterValue,
            onChange: setFilterValue,
            list: withPeopleReadiness ? peopleReadinessFilterList : defaultFilterList
          }}
          options={{
            bizName: formatMessage({ id: 'employee.bizName' }),
            keywordFilterName: 'keyword',
            keywordFilterLabel: withPeopleReadiness ? formatMessage({ id: 'employee.peopleReadiness.keywordFilter' }) : '员工关键字',
            mapFilterValue: (value, getFilterValue) => mapFilterValue(value, getFilterValue, { withTalentAnalysis: !!withPeopleReadiness }),
            tableProps: {
              search: {
                placeholder: withPeopleReadiness ? formatMessage({ id: 'employee.peopleReadiness.keywordFilter' }) : '员工关键字'
              },
              pagination: {
                searchParams: paginationSearchParams.searchParams,
                setSearchParams: paginationSearchParams.setSearchParams
              },
              ...(withPeopleReadiness ? { sortRender, mobileSortToolbar } : {}),
              ...(allowShareActions
                ? {
                    rowKey: 'id',
                    rowSelection: getRowSelection(pageList),
                    selectedRows,
                    batchActions: [
                      {
                        key: 'share-report',
                        label: <ShareReportMessage id="shareReport.action" />,
                        onClick: () => openShareReport(selectedRows)
                      }
                    ],
                    dataFormat: data => {
                      const list = Array.isArray(data?.pageData) ? data.pageData : [];
                      queueMicrotask(() => setPageList(list));
                      return Object.assign({}, data, { list, total: data?.totalCount ?? data?.total ?? 0 });
                    }
                  }
                : {})
            },
            saveData: (data, { fetchOptions }) => {
              const position = (fetchOptions.data.positionEnums || []).find(item => item.value === data.options?.position);
              // 有岗位时部门展示/回填岗位所属部门
              const orgIdFromPosition = position?.tenantOrgId;
              const orgIds = orgIdFromPosition ? [orgIdFromPosition] : Array.isArray(data.tenantOrgIds) ? data.tenantOrgIds : data.tenantOrgIds ? [data.tenantOrgIds] : [];
              const org = orgIds.length ? (fetchOptions.data.orgEnums || []).find(item => String(item.value) === String(orgIds[0])) : null;
              return Object.assign({}, data, {
                tenantOrgIds: org ? { name: org.description, id: org.value } : null,
                options: Object.assign({}, data.options, {
                  position: position ? { name: position.description, id: position.value } : null
                })
              });
            }
          }}
        >
          {typeof children === 'function'
            ? renderProps => {
                listTableRef.current = renderProps.tableOptions?.ref || null;
                return children({
                  ...renderProps,
                  peopleReadinessPortfolio: withPeopleReadiness ? <PeopleReadinessPortfolio apis={apis} /> : null
                });
              }
            : children}
        </BizUnit>
        {importOpen ? (
          <EmployeeImportModal
            apis={apis}
            onCancel={() => setImportOpen(false)}
            onSuccess={() => {
              setListKey(key => key + 1);
            }}
          />
        ) : null}
      </>
    );
  })
);

export default Employee;
