import { createWithRemoteLoader } from '@kne/remote-loader';
import { useMemo } from 'react';
import merge from 'lodash/merge';
import withLocale from './withLocale';
import { useIntl } from '@kne/react-intl';

const insertLeaderPositionField = (list, field) => {
  const next = list.slice(0);
  const leaderIndex = next.findIndex(item => item?.props?.name === 'leaderUserId');
  if (leaderIndex >= 0) {
    next.splice(leaderIndex + 1, 0, field);
  } else {
    next.push(field);
  }
  return next;
};

/** 组织表单：插入负责人岗位（写入顶层 leaderPositionId，由 components-admin buildOrgSavePayload 收进 options） */
export const OrgFormInner = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, list, apis, ...props }) => {
    const [FormInfo, usePreset] = remoteModules;
    const { SuperSelect } = FormInfo.fields;
    const { apis: presetApis } = usePreset();
    const { formatMessage } = useIntl();
    const positionApi = useMemo(() => {
      const base = apis?.positionList || presetApis?.talentSaas?.tenant?.position?.list;
      if (!base) {
        return null;
      }
      return merge({}, base, {
        params: Object.assign({ perPage: 100, currentPage: 1 }, base.params || {}, {
          filter: Object.assign({}, base.params?.filter || {}, { status: 'published' })
        })
      });
    }, [apis?.positionList, presetApis?.talentSaas?.tenant?.position?.list]);

    const formInnerList = useMemo(() => {
      if (!positionApi) {
        return list;
      }
      return insertLeaderPositionField(
        list,
        <SuperSelect
          name="leaderPositionId"
          label={formatMessage({ id: 'tenantUser.orgLeaderPosition' })}
          labelKey="name"
          valueKey="id"
          interceptor="object-output-value"
          single
          allowClear
          api={positionApi}
          description={formatMessage({ id: 'tenantUser.orgLeaderPositionHint' })}
        />
      );
    }, [list, positionApi, formatMessage]);

    return <FormInfo {...props} list={formInnerList} />;
  })
);

export const OrgLeaderFormInner = OrgFormInner;
