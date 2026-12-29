import dayjs from 'dayjs';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withLocale from './withLocale';

export const FEEDBACK_RESULT = {
  pass: { label: 'feedbackPass', tone: 'badgeGreen' },
  hold: { label: 'feedbackHold', tone: 'badgeOrange' },
  reject: { label: 'feedbackReject', tone: 'badgeRed' }
};

export const interviewRangeText = ({ startAt, endAt }) => `${dayjs(startAt).format('YYYY-MM-DD HH:mm')}${endAt ? `-${dayjs(endAt).format('HH:mm')}` : ''}`;

const InterviewFeedbackFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(
  withLocale(({ remoteModules }) => {
    const [FormInfo] = remoteModules;
    const { RadioGroup, Rate, TextArea } = FormInfo.fields;
    const { formatMessage } = useIntl();
    return (
      <FormInfo
        column={1}
        list={[
          <RadioGroup name="result" label={formatMessage({ id: 'feedbackResult' })} rule="REQ" options={Object.entries(FEEDBACK_RESULT).map(([value, { label }]) => ({ value, label: formatMessage({ id: label }) }))} />,
          <Rate name="rating" label={formatMessage({ id: 'feedbackRating' })} />,
          <TextArea name="content" label={formatMessage({ id: 'feedbackContent' })} rule="REQ LEN-0-5000" rows={6} placeholder={formatMessage({ id: 'feedbackContentPlaceholder' })} />
        ]}
      />
    );
  })
);

export default InterviewFeedbackFields;
