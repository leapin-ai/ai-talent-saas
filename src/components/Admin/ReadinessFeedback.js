import { useCallback, useMemo, useState } from 'react';
import { Input, Modal, Typography } from 'antd';
import message from '../../commons/appMessage';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from '@components/TenantAdmin/withLocale';

const TYPE_LABEL_IDS = {
  action_plan: 'tenantAdmin.readinessFeedbackTypeActionPlan',
  skills_changes: 'tenantAdmin.readinessFeedbackTypeSkillsChanges',
  tasks_changes: 'tenantAdmin.readinessFeedbackTypeTasksChanges'
};

const STATUS_LABEL_IDS = {
  open: 'tenantAdmin.readinessFeedbackStatusOpen',
  resolved: 'tenantAdmin.readinessFeedbackStatusResolved',
  closed: 'tenantAdmin.readinessFeedbackStatusClosed'
};

const STATUS_TYPES = {
  open: 'warning',
  resolved: 'success',
  closed: 'default'
};

/** 平台 Admin → 租户管理：查看/处理员工档案提交的就绪度报告反馈 */
const ReadinessFeedback = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:TablePage', 'components-core:Filter']
})(
  withLocale(({ remoteModules, tenant }) => {
    const [usePreset, TablePage, Filter] = remoteModules;
    const { apis, ajax } = usePreset();
    const { formatMessage } = useIntl();
    const { InputFilterItem, SuperSelectFilterItem } = Filter.fields;
    const [reloadKey, setReloadKey] = useState(0);

    const tenantId = tenant?.id;
    const listApi = apis?.talentSaas?.tenantAdmin?.readinessFeedback?.list;
    const resolveApi = apis?.talentSaas?.tenantAdmin?.readinessFeedback?.resolve;

    const resolveFeedback = useCallback(
      async (item, status) => {
        if (!resolveApi || !tenantId) {
          return false;
        }
        let resolveNote = item.resolveNote || '';
        return new Promise(resolve => {
          Modal.confirm({
            title: formatMessage({
              id: status === 'closed' ? 'tenantAdmin.readinessFeedbackCloseConfirm' : 'tenantAdmin.readinessFeedbackResolveConfirm'
            }),
            content: (
              <div style={{ marginTop: 12 }}>
                <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
                  {formatMessage({ id: 'tenantAdmin.readinessFeedbackResolveNote' })}
                </Typography.Paragraph>
                <Input.TextArea
                  rows={3}
                  defaultValue={resolveNote}
                  maxLength={2000}
                  onChange={e => {
                    resolveNote = e.target.value;
                  }}
                  placeholder={formatMessage({ id: 'tenantAdmin.readinessFeedbackResolveNotePlaceholder' })}
                />
              </div>
            ),
            onOk: async () => {
              const { data: resData } = await ajax(
                Object.assign({}, resolveApi, {
                  data: { tenantId, id: item.id, status, resolveNote }
                })
              );
              if (resData.code !== 0) {
                throw new Error(resData.msg || formatMessage({ id: 'tenantAdmin.readinessFeedbackActionFailed' }));
              }
              message.success(
                formatMessage({
                  id: status === 'closed' ? 'tenantAdmin.readinessFeedbackCloseSuccess' : 'tenantAdmin.readinessFeedbackResolveSuccess'
                })
              );
              setReloadKey(key => key + 1);
              resolve(true);
            },
            onCancel: () => resolve(false)
          });
        });
      },
      [ajax, formatMessage, resolveApi, tenantId]
    );

    const reopenFeedback = useCallback(
      async item => {
        if (!resolveApi || !tenantId) {
          return;
        }
        Modal.confirm({
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackReopenConfirm' }),
          onOk: async () => {
            const { data: resData } = await ajax(
              Object.assign({}, resolveApi, {
                data: { tenantId, id: item.id, status: 'open' }
              })
            );
            if (resData.code !== 0) {
              throw new Error(resData.msg || formatMessage({ id: 'tenantAdmin.readinessFeedbackActionFailed' }));
            }
            message.success(formatMessage({ id: 'tenantAdmin.readinessFeedbackReopenSuccess' }));
            setReloadKey(key => key + 1);
          }
        });
      },
      [ajax, formatMessage, resolveApi, tenantId]
    );

    const columns = useMemo(
      () => [
        {
          name: 'employeeName',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackEmployee' }),
          getValueOf: item => item.employeeName || item.employeeId || '-'
        },
        {
          name: 'positionName',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackPosition' }),
          getValueOf: item => item.positionName || '-'
        },
        {
          name: 'type',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackType' }),
          getValueOf: item => (TYPE_LABEL_IDS[item.type] ? formatMessage({ id: TYPE_LABEL_IDS[item.type] }) : item.type || '-')
        },
        {
          name: 'comment',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackComment' }),
          renderType: 'description'
        },
        {
          name: 'reporterName',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackReporter' }),
          getValueOf: item => item.reporterName || '-'
        },
        {
          name: 'status',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackStatus' }),
          renderType: 'status',
          getValueOf: item => {
            const status = STATUS_LABEL_IDS[item.status] ? item.status : 'open';
            return { type: STATUS_TYPES[status], text: formatMessage({ id: STATUS_LABEL_IDS[status] }) };
          }
        },
        {
          name: 'createdAt',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackCreatedAt' }),
          format: 'datetime'
        },
        {
          name: 'actions',
          title: formatMessage({ id: 'tenantAdmin.readinessFeedbackActions' }),
          fixed: 'right',
          renderType: 'options',
          getValueOf: item => {
            if (item.status === 'open') {
              return [
                {
                  children: formatMessage({ id: 'tenantAdmin.readinessFeedbackResolve' }),
                  onClick: () => resolveFeedback(item, 'resolved')
                },
                {
                  children: formatMessage({ id: 'tenantAdmin.readinessFeedbackClose' }),
                  danger: true,
                  onClick: () => resolveFeedback(item, 'closed')
                }
              ];
            }
            return [
              {
                children: formatMessage({ id: 'tenantAdmin.readinessFeedbackReopen' }),
                onClick: () => reopenFeedback(item)
              }
            ];
          }
        }
      ],
      [formatMessage, reopenFeedback, resolveFeedback]
    );

    if (!tenantId || !listApi) {
      return null;
    }

    return (
      <TablePage
        key={reloadKey}
        {...listApi}
        params={{ tenantId }}
        name="admin-readiness-feedback"
        rowKey="id"
        columns={columns}
        filter={{
          list: [
            {
              type: InputFilterItem,
              props: {
                name: 'keyword',
                label: formatMessage({ id: 'tenantAdmin.readinessFeedbackKeyword' })
              }
            },
            {
              type: SuperSelectFilterItem,
              props: {
                name: 'status',
                label: formatMessage({ id: 'tenantAdmin.readinessFeedbackStatus' }),
                single: true,
                options: [
                  { label: formatMessage({ id: 'tenantAdmin.readinessFeedbackStatusOpen' }), value: 'open' },
                  { label: formatMessage({ id: 'tenantAdmin.readinessFeedbackStatusResolved' }), value: 'resolved' },
                  { label: formatMessage({ id: 'tenantAdmin.readinessFeedbackStatusClosed' }), value: 'closed' }
                ]
              }
            },
            {
              type: SuperSelectFilterItem,
              props: {
                name: 'type',
                label: formatMessage({ id: 'tenantAdmin.readinessFeedbackType' }),
                single: true,
                options: Object.keys(TYPE_LABEL_IDS).map(value => ({
                  label: formatMessage({ id: TYPE_LABEL_IDS[value] }),
                  value
                }))
              }
            }
          ],
          mapFilterValue: value => ({
            filter: Filter.getFilterValue(value)
          })
        }}
      />
    );
  })
);

export default ReadinessFeedback;
