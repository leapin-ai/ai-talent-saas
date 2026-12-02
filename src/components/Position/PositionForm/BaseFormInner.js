import { createWithRemoteLoader } from '@kne/remote-loader';
import withLocale from '../withLocale';
import { useIntl } from '@kne/react-intl';
import { isMobile } from '@kne/system-layout';
import RoleContentField from './RoleContentField';
import JobTitleField from './JobTitleField';
import { buildDetailsFields } from './detailsFields';
import style from './baseFormInner.module.scss';
import '@kne/pay-details/dist/index.css';

const buildFieldList = ({ variant, FormInfo, apis, formatMessage, mobile, formModal, isEdit, ajax, recordData }) => {
  const { TextArea } = FormInfo.fields;
  const detailsFields = buildDetailsFields({ FormInfo, apis, formatMessage, mobile });

  // 描述：必填，紧跟组织部门
  const descriptionField = <RoleContentField key="description" FormInfo={FormInfo} Field={TextArea} name="description" label={formatMessage({ id: 'position.description' })} rule="REQ LEN-0-2000" maxLength={2000} showAiButton block />;
  const trailingContentFields = [
    <RoleContentField key="requirement" FormInfo={FormInfo} Field={TextArea} name="requirement" label={formatMessage({ id: 'position.requirement' })} rule="LEN-0-2000" maxLength={2000} showAiButton block />,
    <RoleContentField key="developmentGoal" FormInfo={FormInfo} Field={TextArea} name="developmentGoal" label={formatMessage({ id: 'position.developmentGoal' })} rule="LEN-0-2000" showCounter={false} block />
  ];

  const withDescriptionAfterOrg = fields => {
    const [orgField, ...rest] = fields;
    return orgField ? [orgField, descriptionField, ...rest] : [descriptionField, ...rest];
  };

  if (variant === 'details' || variant === 'basic') {
    return detailsFields;
  }
  if (variant === 'content') {
    // 设计稿：岗位基础字段直接铺在创建/编辑页，不再塞进「编辑基础信息」弹窗
    const jobTitle = formModal != null ? [<JobTitleField key="jobTitle" FormInfo={FormInfo} formModal={formModal} apis={apis} isEdit={isEdit} ajax={ajax} recordData={recordData} basicsInline />] : [];
    const details = buildDetailsFields({ FormInfo, apis, formatMessage, mobile, required: true, orgInterceptor: false });
    return [...jobTitle, ...withDescriptionAfterOrg(details), ...trailingContentFields];
  }
  return [...withDescriptionAfterOrg(detailsFields), ...trailingContentFields];
};

const BaseFormInner = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(
  withLocale(({ remoteModules, apis, variant = 'full', formModal, isEdit, ajax, recordData, ...props }) => {
    const [FormInfo] = remoteModules;
    const { formatMessage } = useIntl();
    const mobile = isMobile();
    const list = buildFieldList({ variant, FormInfo, apis, formatMessage, mobile, formModal, isEdit, ajax, recordData });

    return <FormInfo {...props} column={1} list={list} />;
  })
);

export default BaseFormInner;
