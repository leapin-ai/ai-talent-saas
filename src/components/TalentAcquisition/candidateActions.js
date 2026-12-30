import dayjs from 'dayjs';
import { stageText } from './constants';
import { previousStageOf } from './helpers';
import { nextStageOf, stageActionsOf } from './stageActions';
import { openFeedbackModal, openFeedbackRequestModal, openScheduleModal } from './interviewArrange';
import { openOfferModal } from './offerSend';
import { openRestoreModal } from './restorePipeline';

const INVITE_DAYS = 14;

/** 邀请不能晚于职位截止日；职位没有截止日或已过期时不限制，交给服务端判断 */
const inviteDeadlineOf = job => (job?.deadline && !dayjs(job.deadline).isBefore(dayjs(), 'day') ? dayjs(job.deadline) : null);

const defaultExpiresOf = (invite, deadline) => {
  if (invite?.expiresAt && dayjs(invite.expiresAt).isAfter(dayjs())) {
    return dayjs(invite.expiresAt);
  }
  const next = dayjs().add(INVITE_DAYS, 'day');
  return deadline && deadline.isBefore(next) ? deadline : next;
};

/** 详情页与列表共用：返回 candidate => { main, common }，两者都是 ButtonGroup 可用的按钮配置 */
const createCandidateActions = ({ formModal, confirmModal, FormInfo, formatMessage, message, ajax, apis, uploadFile, onChanged, onEditResume }) => {
  const { TextArea, DatePicker } = FormInfo.fields;
  const t = (id, values) => formatMessage({ id }, values);

  const post = async (api, data) => {
    const { data: resData } = await ajax(Object.assign({}, api, { data }));
    if (resData.code !== 0) {
      // ajax errorHandler 已提示，勿再 toast
      return null;
    }
    await onChanged();
    return resData.data || true;
  };

  const openFieldModal = ({ title, saveText, data, field, onSubmit }) => {
    const modalApi = formModal({
      title,
      saveText,
      size: 'small',
      formProps: {
        data,
        onSubmit: async values => {
          const result = await onSubmit(values);
          if (!result) return false;
          modalApi.close();
        }
      },
      children: <FormInfo column={1} list={[field]} />
    });
  };

  return ({ application, interview, invites = [], interviews = [], logs }) => {
    const id = String(application.id);
    const job = application.taJob;
    const name = application.taCandidate?.name || '';
    const invite = invites[0];
    const round = interviews[0];
    const next = nextStageOf(application.stage === 'screening' ? 'applied' : application.stage, job?.pipelineConfig);
    const modalContext = { formModal, formatMessage, message };

    const openInvite = ({ title, api, target, done }) => {
      const deadline = inviteDeadlineOf(job);
      openFieldModal({
        title,
        data: { expires: defaultExpiresOf(invite, deadline).format('YYYY-MM-DD') },
        field: <DatePicker name="expires" label={t('cardExpiresAt')} rule="REQ" interceptor="date-string" disabledDate={date => date.isBefore(dayjs(), 'day') || (!!deadline && date.isAfter(deadline, 'day'))} />,
        onSubmit: async values => {
          const result = await post(api, { id: String(target), expires: dayjs(values.expires).endOf('day').toISOString() });
          if (result) {
            message.success(t(done));
          }
          return result;
        }
      });
    };
    const openSchedule = () => openScheduleModal({ ...modalContext, application, interviews, onSubmit: values => post(apis.interviewSchedule, Object.assign({ id }, values)) });
    const openFeedback = () => openFeedbackModal({ ...modalContext, interview: round, onSubmit: values => post(apis.interviewFeedback, values) });
    const openOffer = title => openOfferModal({ ...modalContext, ajax, taApis: apis, uploadFile, application, title, onSubmit: values => post(apis.offer, Object.assign({ id }, values)) });
    const confirmPost = (title, api, data) => () => confirmModal({ title, onConfirm: () => post(api, Object.assign({ id }, data)) });

    const ACTIONS = {
      advance: { children: t('advanceTo', { stage: stageText(formatMessage, next) }), onClick: confirmPost(t('confirmAdvance', { name, stage: stageText(formatMessage, next) }), apis.applicationAdvance, { stage: next }) },
      hire: { children: t('markHired'), onClick: confirmPost(t('confirmHire', { name }), apis.hire) },
      offerSend: { children: t('sendOffer'), onClick: () => openOffer(t('sendOffer')) },
      offerResend: { children: t('resendOffer'), onClick: () => openOffer(t('resendOffer')) },
      inviteSend: { children: t('inviteAi'), onClick: () => openInvite({ title: t('inviteAi'), api: apis.applicationInvite, target: id, done: 'aiInviteSent' }) },
      inviteResend: { children: t('aiInviteResend'), onClick: () => openInvite({ title: t('aiInviteResend'), api: apis.inviteResend, target: invite.id, done: 'aiInviteSent' }) },
      inviteExpires: { children: t('aiInviteExpires'), onClick: () => openInvite({ title: t('aiInviteExpires'), api: apis.inviteExpires, target: invite.id, done: 'aiInviteExpiresSaved' }) },
      inviteCancel: { children: t('aiInviteCancel'), danger: true, onClick: confirmPost(t('confirmInviteCancel', { name }), apis.inviteCancel, { id: String(invite?.id) }) },
      schedule: { children: t('interviewSchedule'), onClick: openSchedule },
      reschedule: { children: t('interviewReschedule'), onClick: openSchedule },
      nextRound: { children: t('interviewNextRound'), onClick: openSchedule },
      feedback: { children: t('feedbackFill'), onClick: openFeedback },
      feedbackEdit: { children: t('feedbackEdit'), onClick: openFeedback },
      feedbackRequest: { children: t('feedbackRequest'), onClick: () => openFeedbackRequestModal({ ...modalContext, interview: round, onSubmit: values => post(apis.interviewFeedbackRequest, values) }) },
      interviewResend: {
        children: t('interviewInviteResend'),
        onClick: async () => {
          if (await post(apis.interviewResend, { id: String(round.id) })) {
            message.success(t('interviewMailResent'));
          }
        }
      },
      restore: {
        children: t('restore'),
        onClick: () => openRestoreModal({ formModal, FormInfo, formatMessage, job, defaultStage: previousStageOf(logs), onRestore: async stage => !!(await post(apis.applicationAdvance, { id, stage })) })
      },
      resume: { children: t('resumeEditAction'), onClick: () => onEditResume(application) },
      note: {
        children: t('noteAdd'),
        onClick: () =>
          openFieldModal({
            title: t('noteAdd'),
            field: <TextArea name="content" label={t('note')} rule="REQ" block />,
            onSubmit: values => post(apis.note, { id, content: values.content })
          })
      },
      archive: {
        children: t('archive'),
        danger: true,
        onClick: () =>
          openFieldModal({
            title: t('confirmArchive'),
            saveText: t('archive'),
            field: <TextArea name="reason" label={t('archiveReason')} placeholder={t('archiveReasonPlaceholder')} rule="LEN-0-200" block />,
            onSubmit: values => post(apis.applicationArchive, { id, reason: String(values.reason || '').trim() || 'manual' })
          })
      }
    };

    const { main, common } = stageActionsOf({ application, interview, invites, interviews });
    const buttonsOf = keys => keys.map(key => Object.assign({ key }, ACTIONS[key]));
    return { main: buttonsOf(main), common: buttonsOf(common) };
  };
};

export default createCandidateActions;
