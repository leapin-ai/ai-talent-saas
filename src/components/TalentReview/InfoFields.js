import { useMemo } from 'react';
import classnames from 'classnames';
import dayjs from 'dayjs';
import { Button, Flex, Tooltip } from 'antd';
import { FileTextOutlined, ProfileOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { LANGUAGES } from './constants';
import { buildEmployeeOrgTreeList } from './buildEmployeeOrgTreeList';
import style from './style.module.scss';

/** 结束日（按日末）须晚于当前时刻；与入库 endOf('day') 一致 */
export const isProjectPeriodEndAfterNow = period => {
  const end = Array.isArray(period) ? period[1] : null;
  if (!end) {
    return true;
  }
  return dayjs(end).endOf('day').isAfter(dayjs());
};

/**
 * antd 6 RangePicker disabledDate(current, { from })：
 * 第一段（开始，from 为空）可选过去；第二段（结束，已有 from）禁用过去。
 * 不用 onFocus+state，避免 FormInfo list 重渲染导致选择器重挂、选不出日期。
 */
const disableProjectPeriodEndDate = (current, info) => {
  if (!current || !current.endOf('day').isBefore(dayjs())) {
    return false;
  }
  return !!info?.from;
};

const SectionTitle = ({ icon, children }) => (
  <Flex component="span" align="center" gap={8} style={{ display: 'inline-flex' }}>
    <span className={style['card-title-icon']}>{icon}</span>
    {children}
  </Flex>
);

/** 「Review Information」两组表单（须放在 FormInfo 的 Form 内）；disabled 时用于详情只读 */
const InfoFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset', 'components-admin:Tenant@TenantUserSelect']
})(({ remoteModules, disabled }) => {
  const [FormInfo, usePreset, TenantUserSelect] = remoteModules;
  const { Input, TextArea, Select, DateRangePicker } = FormInfo.fields;
  const { useOnChange } = FormInfo.hooks;
  const { ajax, apis } = usePreset();
  const { formatMessage } = useIntl();
  const req = rule => (disabled ? undefined : rule);
  const projectTimePlaceholder = [formatMessage({ id: 'startDatePlaceholder' }), formatMessage({ id: 'endDatePlaceholder' })];
  const reviewPeriodPlaceholder = [formatMessage({ id: 'reviewPeriodStartPlaceholder' }), formatMessage({ id: 'reviewPeriodEndPlaceholder' })];

  // 组织树人数必须与邀请同源（雇员），不能用 tenant.orgList 的租户用户 userCount
  const orgApi = useMemo(
    () => ({
      loader: async () => {
        const { data: resData } = await ajax(Object.assign({}, apis.talentSaas.tenant.talentReview.orgSource));
        if (resData?.code !== 0) {
          throw new Error(resData?.msg || 'org source failed');
        }
        const payload = resData.data || {};
        return buildEmployeeOrgTreeList(payload.orgs || [], payload.employees || [], {
          ungroupedLabel: formatMessage({ id: 'ungrouped' })
        });
      }
    }),
    [ajax, apis.talentSaas.tenant.talentReview.orgSource, formatMessage]
  );

  // 不用 TenantUserSelect.Input（自带 object-output-value 会丢掉 name），保留 { id, name }
  const OwnerSelect = props => {
    const render = useOnChange(
      Object.assign(
        {
          single: true,
          isPopup: false,
          allowClear: true,
          orgApi,
          userApi: apis.talentSaas.tenant.employee.selectPeople,
          disabled,
          placeholder: formatMessage({ id: 'select' })
        },
        props
      )
    );
    return render(TenantUserSelect.Field);
  };

  return (
    <Flex vertical gap={24} className={classnames(style['info-form'], style['info-flat'])}>
      <FormInfo
        title={<SectionTitle icon={<ProfileOutlined />}>{formatMessage({ id: 'projectBasicInfo' })}</SectionTitle>}
        column={2}
        list={[
          <Input name="name" label={formatMessage({ id: 'reviewName' })} rule={req('REQ LEN-0-100')} placeholder={formatMessage({ id: 'projectNamePlaceholder' })} disabled={disabled} />,
          <Select
            name="language"
            label={formatMessage({ id: 'language' })}
            rule={req('REQ')}
            placeholder={formatMessage({ id: 'select' })}
            options={LANGUAGES.map(item => ({ value: item.value, label: formatMessage({ id: item.labelId }) }))}
            disabled={disabled}
          />,
          <DateRangePicker
            name="period"
            label={formatMessage({ id: 'projectTime' })}
            tips={formatMessage({ id: 'projectTimeTip' })}
            rule={req('REQ PERIOD_END_AFTER_NOW')}
            placeholder={projectTimePlaceholder}
            disabled={disabled}
            disabledDate={disableProjectPeriodEndDate}
          />,
          <DateRangePicker
            name="reviewPeriod"
            label={formatMessage({ id: 'reviewPeriod' })}
            tips={formatMessage({ id: 'reviewPeriodTip' })}
            placeholder={reviewPeriodPlaceholder}
            disabled={disabled}
          />,
          <OwnerSelect name="owner" label={formatMessage({ id: 'projectOwner' })} block />
        ]}
      />
      <FormInfo
        title={<SectionTitle icon={<FileTextOutlined />}>{formatMessage({ id: 'reviewDescription' })}</SectionTitle>}
        extra={
          disabled ? null : (
            <Tooltip title={formatMessage({ id: 'notSupported' })}>
              <Button size="small" disabled>
                {formatMessage({ id: 'oneClickGeneration' })}
              </Button>
            </Tooltip>
          )
        }
        column={1}
        list={[<TextArea name="description" rule={req('LEN-0-2000')} rows={4} placeholder={formatMessage({ id: 'descriptionPlaceholder' })} disabled={disabled} block />]}
      />
    </Flex>
  );
});

export default InfoFields;
