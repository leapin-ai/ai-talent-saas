import { FormatMessage } from './withLocale';

/**
 * 用户列表 TablePage 多选批量操作（components-admin UserList → plugins.tenantAdmin.getUserListBatchActions）
 * label 用本插件 FormatMessage；toast 用调用方 formatMessage + defaultMessage（UserList 文案命名空间不同）
 */
const summarizeSyncResults = results =>
  (results || []).reduce(
    (acc, item) => {
      const status = item?.status;
      if (status === 'created') acc.created += 1;
      else if (status === 'linked') acc.linked += 1;
      else if (status === 'already_linked') acc.alreadyLinked += 1;
      else if (status === 'skipped_no_contact') acc.noContact += 1;
      else if (status === 'conflict') acc.conflict += 1;
      return acc;
    },
    { created: 0, linked: 0, alreadyLinked: 0, noContact: 0, conflict: 0 }
  );

const getUserListBatchActions = ({ selectedRows, apis, ajax, clearSelection, reload, formatMessage, message }) => {
  if (!apis?.reconcileFromUsers || !ajax) {
    return [];
  }
  return [
    {
      key: 'sync-employees-selected',
      label: <FormatMessage id="tenantUser.syncEmployeesSelected" />,
      onClick: async ({ selectedRows: rows }) => {
        const list = rows?.length ? rows : selectedRows || [];
        const tenantUserIds = list.map(row => String(row.id)).filter(Boolean);
        if (!tenantUserIds.length) {
          message.warning(
            formatMessage({
              id: 'tenantUser.syncEmployeesNeedSelection',
              defaultMessage: '请先勾选要同步的用户'
            })
          );
          return;
        }
        try {
          const { data: resData } = await ajax(
            Object.assign({}, apis.reconcileFromUsers, {
              data: { tenantUserIds }
            })
          );
          if (resData?.code !== 0) {
            message.error(
              resData?.msg ||
                formatMessage({
                  id: 'tenantUser.syncEmployeesFailed',
                  defaultMessage: '同步员工档案失败'
                })
            );
            return;
          }
          const counts = summarizeSyncResults(resData?.data?.results);
          message.success(
            formatMessage(
              {
                id: 'tenantUser.syncEmployeesSelectedDone',
                defaultMessage:
                  '已同步选中用户：新建 {created}，关联 {linked}，已关联 {alreadyLinked}，无联系方式跳过 {noContact}，冲突 {conflict}'
              },
              counts
            )
          );
          clearSelection?.();
          reload?.();
        } catch (e) {
          message.error(
            formatMessage({
              id: 'tenantUser.syncEmployeesFailed',
              defaultMessage: '同步员工档案失败'
            })
          );
        }
      }
    }
  ];
};

export default getUserListBatchActions;
