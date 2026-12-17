import PayDetails from '@kne/pay-details';
import SuggestedRolesField from './SuggestedRolesField';

export const buildDetailsFields = ({ FormInfo, apis, formatMessage, mobile, required = true, orgInterceptor = true }) => {
  const { Select, AddressSelect, FunctionSelect, SuperSelectTree } = FormInfo.fields;
  // 组织部门必填（描述字段在 BaseFormInner 中紧跟其后且单独 REQ）；语言 / 地点 / 职能 / 薪资等均为选填
  const orgRule = required ? 'REQ' : undefined;

  return [
    <SuperSelectTree
      key="tenantOrgId"
      name="tenantOrgId"
      label={formatMessage({ id: 'position.department' })}
      api={apis.orgList}
      valueKey="id"
      labelKey="name"
      single
      {...(orgInterceptor ? { interceptor: 'object-output-value' } : {})}
      rule={orgRule}
    />,
    <SuggestedRolesField key="suggestedRoles" />,
    <Select
      key="language"
      name="language"
      label={formatMessage({ id: 'position.language' })}
      options={[
        { label: formatMessage({ id: 'language.zh-CN' }), value: 'zh-CN' },
        { label: formatMessage({ id: 'language.en-US' }), value: 'en-US' }
      ]}
    />,
    <Select
      key="locationType"
      name="locationType"
      label={formatMessage({ id: 'position.locationType' })}
      options={[
        { label: formatMessage({ id: 'locationType.on-site' }), value: 'on-site' },
        { label: formatMessage({ id: 'locationType.remote' }), value: 'remote' }
      ]}
    />,
    <AddressSelect
      key="location"
      name="location"
      label={formatMessage({ id: 'position.city' })}
      display={context => {
        const { formData } = context;
        return formData.locationType === 'on-site';
      }}
      isPopup={!mobile}
    />,
    <FunctionSelect key="capacity" name="capacity" label={formatMessage({ id: 'position.capacity' })} single isPopup={false} />,
    <PayDetails key="salary" name="salary" label={formatMessage({ id: 'position.salary' })} defaultValue={{ currency: 'CNY' }} rule="PAY_SALARY" />
  ];
};
