import dayjs from 'dayjs';
import { useIntl } from '@kne/react-intl';
import SendFormInner, { buildSendBody } from './SendFormInner';
import SendResult from './SendResult';
import { flowLanguage, notifyError, questionnaireLanguage } from './common';

/** 创建时存的 managerRecipients → 发送表单：有租户用户进组织选择，仅邮箱进手动行 */
const plannedManagerFields = recipients => {
  const rows = Array.isArray(recipients) ? recipients : [];
  const org = rows.filter(item => item?.tenantUserId);
  const members = org.length ? { id: String(org[0].tenantUserId), name: org[0].name || '' } : null;
  const participants = rows
    .filter(item => !item?.tenantUserId && String(item?.email || '').trim())
    .map(item => ({ name: String(item?.name || '').trim(), email: String(item.email || '').trim() }))
    .slice(0, 1);
  return { members, participants };
};

/**
 * 批量发送问卷邮件。
 * 经理/员工多 Role：各选各的收件人（items）；补充问卷仍可共用勾选。
 * 传入 fixedKind（阶段里的「去发送」）时问卷类型由阶段决定；不传（列表批量发送）才可选类型。
 */
const useSendReadiness = ({ useFormModal, useModal, call, api, onDone }) => {
  const formModal = useFormModal();
  const modal = useModal();
  const { formatMessage } = useIntl();
  const t = id => formatMessage({ id: `tenantAdmin.readiness.${id}` });

  return async (runs, fixedKind) => {
    const kind = fixedKind || 'manager';
    let defaultDeadline;
    try {
      const res = await call(api.sendDefaults, { kind, runIds: runs.map(run => String(run.id)) });
      defaultDeadline = res?.deadline ? dayjs(res.deadline) : undefined;
    } catch (e) {
      notifyError(e);
    }

    const data = {
      kind,
      language: flowLanguage(runs.map(run => questionnaireLanguage(run, kind))),
      deadline: defaultDeadline,
      participants: [],
      members: kind === 'manager' ? null : [],
      // staff/reassess：显式 []，取消勾选后若表单去掉字段也不会在提交时「漏传=发全部」
      personIds: kind === 'staff' || kind === 'reassess' ? [] : undefined
    };

    const perRun = runs.length > 1 && (kind === 'manager' || kind === 'staff');
    if (perRun) {
      runs.forEach(run => {
        const id = String(run.id);
        if (kind === 'manager') {
          const planned = plannedManagerFields(run.managerRecipients);
          data[`run_${id}_members`] = planned.members;
          data[`run_${id}_participants`] = planned.participants;
        } else {
          data[`run_${id}_members`] = [];
          data[`run_${id}_participants`] = [];
          data[`run_${id}_personIds`] = [];
        }
      });
    } else if (kind === 'manager' && runs.length === 1) {
      const planned = plannedManagerFields(runs[0].managerRecipients);
      data.members = planned.members;
      data.participants = planned.participants;
    }

    const formApi = formModal({
      title: fixedKind ? `${t('send')} · ${t(`kind.${fixedKind}`)}` : t('batchSend'),
      size: perRun ? 'large' : 'default',
      saveText: t('send'),
      formProps: {
        data,
        onSubmit: async formData => {
          try {
            const result = await call(api.sendBatch, buildSendBody(runs, formData, fixedKind));
            formApi.close();
            onDone?.();
            modal({ title: t('sendResult'), footer: null, children: <SendResult result={result} /> });
          } catch (e) {
            notifyError(e);
            return false;
          }
        }
      },
      children: <SendFormInner runs={runs} call={call} api={api} fixedKind={fixedKind} />
    });
  };
};

export default useSendReadiness;
