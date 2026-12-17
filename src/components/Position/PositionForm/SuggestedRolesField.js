import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';

/** 岗位建议角色（写入 options.suggestedRoleIds，仅创建用户时预填） */
const SuggestedRolesField = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset']
})(
  withLocale(({ remoteModules }) => {
    const [FormInfo, usePreset] = remoteModules;
    const { SuperSelect } = FormInfo.fields;
    const { apis } = usePreset();
    const { formatMessage } = useIntl();
    const roleListApi = apis?.tenant?.role?.list || apis?.tenant?.roleList;
    if (!roleListApi) {
      return null;
    }
    return (
      <SuperSelect
        name="options.suggestedRoleIds"
        label={formatMessage({ id: 'position.suggestedRoles' })}
        api={roleListApi}
        valueKey="id"
        labelKey="name"
        interceptor="array-output-value"
        allowClear
      />
    );
  })
);

export default SuggestedRolesField;
