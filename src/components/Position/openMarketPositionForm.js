import message from '../../commons/appMessage';
import merge from 'lodash/merge';
import BaseFormInner, { createPaySalary, savePosition, toSavePayload } from './PositionForm';

/**
 * 内部人才市场：创建/编辑岗位弹窗（共用 BaseFormInner，无 readiness / 邀请步骤）
 */
const toFormData = record => {
  if (!record) {
    return { language: 'zh-CN' };
  }
  const orgId = record.tenantOrgId;
  const tenantOrgId = orgId == null || orgId === '' ? null : typeof orgId === 'object' ? orgId : { id: orgId, name: record.departmentName || String(orgId) };
  return Object.assign({}, record, { tenantOrgId });
};

const openMarketPositionForm = ({ formModal, ajax, apis, formatMessage, record, onSuccess }) => {
  const isEdit = !!record?.id;
  const formApi = formModal({
    title: formatMessage({ id: isEdit ? 'action.edit' : 'position.create' }),
    size: 'large',
    formProps: {
      data: toFormData(record),
      rules: { PAY_SALARY: createPaySalary(formatMessage) },
      onSubmit: async values => {
        const payload = toSavePayload(values);
        if (isEdit) {
          const resData = await savePosition({ ajax, apis, payload, record });
          if (resData.code !== 0) {
            message.error(resData.msg || formatMessage({ id: 'position.saveFailed' }));
            return false;
          }
          message.success(formatMessage({ id: 'position.saveSuccess' }));
        } else {
          const { data: resData } = await ajax(typeof apis.create === 'function' ? apis.create({ formData: payload, options: {} }) : merge({}, apis.create, { data: payload }));
          if (resData.code !== 0) {
            message.error(resData.msg || formatMessage({ id: 'position.saveFailed' }));
            return false;
          }
          message.success(formatMessage({ id: 'position.createSuccess' }));
        }
        formApi.close();
        onSuccess?.();
      }
    },
    // content：含岗位名称；传 formModal 供 JobTitleField 内嵌基础信息，无 readiness
    children: <BaseFormInner apis={apis} variant="content" formModal={formModal} isEdit={isEdit} ajax={ajax} recordData={record} />
  });
  return formApi;
};

export default openMarketPositionForm;
