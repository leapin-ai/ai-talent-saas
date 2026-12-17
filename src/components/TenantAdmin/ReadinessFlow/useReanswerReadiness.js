import dayjs from 'dayjs';
import { useIntl } from '@kne/react-intl';
import ResendFormInner from './ResendFormInner';
import { notifyError } from './common';

/** 未过期的「之前有效期」优先带入；否则用项目默认截止；都没有再用 +7 天 */
const pickDefaultDeadline = ({ previousExpiresAt, projectDeadline }) => {
  if (previousExpiresAt && dayjs(previousExpiresAt).isAfter(dayjs())) {
    return dayjs(previousExpiresAt);
  }
  if (projectDeadline) {
    const fromProject = dayjs(projectDeadline).endOf('day');
    if (fromProject.isAfter(dayjs())) {
      return dayjs(projectDeadline).startOf('day');
    }
  }
  return dayjs().add(7, 'day').startOf('day');
};

/**
 * 重新回答（经理 / 员工 / 补充问卷共用）：一律弹窗设置新有效期。
 * 若原邀请/项目截止未过期，自动带入；已过期则默认 +7 天供修改。
 * submit({ kind, personId, deadline }) 由调用方注入。
 */
const useReanswerReadiness = ({ useFormModal, call, api }) => {
  const formModal = useFormModal();
  const { formatMessage } = useIntl();
  const t = (id, values) => formatMessage({ id: `tenantAdmin.readiness.${id}` }, values);

  return async ({ runId, kind, personId, previousExpiresAt, submit }) => {
    let projectDeadline;
    try {
      const res = await call(api.sendDefaults, { kind, runIds: [String(runId)] });
      projectDeadline = res?.deadline || undefined;
    } catch (e) {
      notifyError(e);
    }

    const defaultDeadline = pickDefaultDeadline({ previousExpiresAt, projectDeadline });

    const formApi = formModal({
      title: t('reanswerDeadlineTitle'),
      size: 'small',
      saveText: t('reanswer'),
      formProps: {
        data: { deadline: defaultDeadline },
        onSubmit: async formData => {
          const deadline = dayjs(formData.deadline).format('YYYY-MM-DD');
          const result = await submit({ kind, personId, deadline });
          if (!result) {
            return false;
          }
          formApi.close();
        }
      },
      children: <ResendFormInner tip={t('reanswerDeadlineTip')} />
    });
  };
};

export default useReanswerReadiness;
