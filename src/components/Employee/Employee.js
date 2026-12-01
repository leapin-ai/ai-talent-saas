import { useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from './withLocale';
import getColumns from './getColumns';
import BaseFormInner from './EmployeeForm/BaseFormInner';
import PeopleReadinessPortfolio from './PeopleReadinessPortfolio';
import { LinkUserAction, UnlinkUserAction, ViewUserAction } from './Actions';
import { TENANT_ADMIN_PERMISSIONS } from '@components/TenantAdmin/constants';
import useShareReport from '@components/ShareReport/useShareReport';
import { FormatMessage as ShareReportMessage } from '@components/ShareReport/withLocale';
import useTablePaginationSearchParams from '../../commons/useTablePaginationSearchParams';

const mapFilterValue = (value, getFilterValue) => ({
  filter: getFilterValue(value)
});

const Employee = createWithRemoteLoader({
  modules: [
    'components-admin:BizUnit',
    'components-core:Filter',
    'components-core:FormInfo@fields.AddressSelect',
    'components-core:Permissions@usePermissionsPass',
    'components-core:TablePage@Table',
    'components-core:FormInfo@useFormModal',
    'components-core:Global@usePreset'
  ]
})(
  withLocale(({ remoteModules, baseUrl, apis, onDetail, onPositionDetail, withPeopleReadiness, children, ...props }) => {
    const [BizUnit, Filter, AddressSelect, usePermissionsPass, Table, useFormModal, usePreset] = remoteModules;
    const AddressEnum = AddressSelect.AddressEnum || AddressSelect.Enum;
    const { InputFilterItem, SuperSelectFilterItem } = Filter.fields;
    const { formatMessage } = useIntl();
    const paginationSearchParams = useTablePaginationSearchParams();
    const canCreate = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.employeeCreate });
    const canEdit = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.employeeEdit });
    const canRemove = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.employeeRemove });
    const canLinkUser = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.employeeLinkUser });
    const canViewUser = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.userManagement });
    const canShare = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.employeeShare });
    const [pageList, setPageList] = useState([]);
    const { selectedRows, getRowSelection } = Table.useSelectedRow({ rowKey: 'id' });
    const openShareReport = useShareReport({ kind: 'employee', useFormModal, usePreset, getName: item => item.name || item.nameEn || '' });

    const listApis = Object.assign({}, apis, {
      create: canCreate ? apis.create : null,
      save: canEdit ? apis.save : null,
      remove: canRemove ? apis.remove : null
    });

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
      <BizUnit
        {...props}
        isNext
        apis={listApis}
        getColumns={() =>
          getColumns({
            onDetail,
            onPositionDetail,
            formatMessage,
            addressRender: value => <AddressEnum name={value} />
          })
        }
        getFormInner={({ apis: formApis, action }) => <BaseFormInner apis={formApis} action={action} />}
        getActionList={getActionList}
        name="employee"
        searchParamsValue={[{ name: 'id', label: 'ID' }]}
        filter={{
          list: [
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
          ]
        }}
        options={{
          bizName: formatMessage({ id: 'employee.bizName' }),
          keywordFilterName: 'keyword',
          keywordFilterLabel: '员工关键字',
          mapFilterValue,
          tableProps: {
            pagination: {
              searchParams: paginationSearchParams.searchParams,
              setSearchParams: paginationSearchParams.setSearchParams
            },
            ...(canShare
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
          ? renderProps =>
              children({
                ...renderProps,
                peopleReadinessPortfolio: withPeopleReadiness ? <PeopleReadinessPortfolio apis={apis} /> : null
              })
          : children}
      </BizUnit>
    );
  })
);

export default Employee;
