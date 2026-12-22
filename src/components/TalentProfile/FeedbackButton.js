import { useState } from 'react';
import { App, Button, Flex, Input, Modal } from 'antd';
import { MessageOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import classnames from 'classnames';
import withLocale from './withLocale';
import style from './style.module.scss';

const FEEDBACK_TYPE_OPTIONS = [
  { value: 'action_plan', labelKey: 'talentProfile.feedbackTypeActionPlan' },
  { value: 'skills_changes', labelKey: 'talentProfile.feedbackTypeSkillsChanges' },
  { value: 'tasks_changes', labelKey: 'talentProfile.feedbackTypeTasksChanges' }
];

/** 员工档案 Tab 栏「Feedback」：对整份就绪度报告提交反馈 */
const FeedbackButton = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, employeeId, positionId }) => {
    const [usePreset] = remoteModules;
    const { ajax, apis } = usePreset();
    const { message } = App.useApp();
    const { formatMessage } = useIntl();
    const [open, setOpen] = useState(false);
    const [type, setType] = useState(FEEDBACK_TYPE_OPTIONS[0].value);
    const [comment, setComment] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const api = apis?.talentSaas?.tenant?.employee?.reportReadinessFeedback;
    if (!api || !employeeId || String(employeeId).startsWith('draft-')) {
      return null;
    }

    const openModal = () => {
      setType(FEEDBACK_TYPE_OPTIONS[0].value);
      setComment('');
      setOpen(true);
    };

    const submit = async () => {
      const text = comment.trim();
      if (!text) {
        return;
      }
      setSubmitting(true);
      try {
        const { data: resData } = await ajax(
          Object.assign({}, api, {
            data: {
              employeeId: String(employeeId),
              positionId: positionId != null && positionId !== '' ? String(positionId) : undefined,
              type,
              comment: text
            }
          })
        );
        if (resData.code !== 0) {
          throw new Error(resData.msg || formatMessage({ id: 'talentProfile.feedbackFailed' }));
        }
        message.success(formatMessage({ id: 'talentProfile.feedbackSuccess' }));
        setOpen(false);
      } catch (e) {
        message.error(e.message || formatMessage({ id: 'talentProfile.feedbackFailed' }));
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <>
        <Button type="link" className={style['feedback-btn']} icon={<MessageOutlined />} onClick={openModal}>
          {formatMessage({ id: 'talentProfile.feedback' })}
        </Button>
        <Modal
          title={formatMessage({ id: 'talentProfile.feedback' })}
          open={open}
          width={480}
          onCancel={() => setOpen(false)}
          footer={
            <Flex justify="end" gap={8}>
              <Button onClick={() => setOpen(false)}>{formatMessage({ id: 'talentProfile.feedbackCancel' })}</Button>
              <Button type="primary" loading={submitting} disabled={!comment.trim()} onClick={submit}>
                {formatMessage({ id: 'talentProfile.feedbackSubmit' })}
              </Button>
            </Flex>
          }
        >
          <div className={style['feedback-body']}>
            <div className={style['feedback-section']}>
              <div className={style['feedback-label']}>{formatMessage({ id: 'talentProfile.feedbackType' })}</div>
              <div className={style['feedback-types']} role="radiogroup">
                {FEEDBACK_TYPE_OPTIONS.map(option => {
                  const selected = type === option.value;
                  return (
                    <button key={option.value} type="button" role="radio" aria-checked={selected} className={classnames(style['feedback-type'], selected && style['feedback-type-selected'])} onClick={() => setType(option.value)}>
                      {formatMessage({ id: option.labelKey })}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className={style['feedback-section']}>
              <div className={style['feedback-label']}>{formatMessage({ id: 'talentProfile.feedbackCommentLabel' })}</div>
              <Input.TextArea
                value={comment}
                onChange={e => setComment(String(e.target.value || '').slice(0, 1000))}
                placeholder={formatMessage({ id: 'talentProfile.feedbackPlaceholder' })}
                autoSize={{ minRows: 4, maxRows: 8 }}
                maxLength={1000}
              />
            </div>
          </div>
        </Modal>
      </>
    );
  })
);

export default FeedbackButton;
