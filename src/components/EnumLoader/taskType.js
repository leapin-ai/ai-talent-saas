import { createFormatMessage } from './withLocale';

const taskType = ({ locale }) => {
  const formatMessage = createFormatMessage(locale);
  return [
    { value: 'sync-org', description: formatMessage({ id: 'enumLoader.taskTypeSyncOrg' }), type: 'warning' },
    { value: 'sync-org-send-message', description: formatMessage({ id: 'enumLoader.taskTypeSyncOrgSendMessage' }), type: 'warning' },
    { value: 'parse-resume', description: formatMessage({ id: 'enumLoader.taskTypeParseResume' }), type: 'info' },
    { value: 'invite-video-asr', description: formatMessage({ id: 'enumLoader.taskTypeInviteVideoAsr' }), type: 'info' },
    { value: 'Readiness', description: formatMessage({ id: 'enumLoader.taskTypeReadiness' }), type: 'other' },
    { value: 'ReadinessPublish', description: formatMessage({ id: 'enumLoader.taskTypeReadinessPublish' }), type: 'other' },
    { value: 'ReadinessRoleApply', description: formatMessage({ id: 'enumLoader.taskTypeReadinessRoleApply' }), type: 'other' },
    { value: 'readiness-answer-sync', description: formatMessage({ id: 'enumLoader.taskTypeReadinessAnswerSync' }), type: 'other' },
    { value: 'readiness-video-asr', description: formatMessage({ id: 'enumLoader.taskTypeReadinessVideoAsr' }), type: 'info' },
    { value: 'TaOfferSend', description: formatMessage({ id: 'enumLoader.taskTypeTaOfferSend' }), type: 'info' },
    { value: 'ta-interview-sync', description: formatMessage({ id: 'enumLoader.taskTypeTaInterviewSync' }), type: 'info' },
    { value: 'ta-interview-remind', description: formatMessage({ id: 'enumLoader.taskTypeTaInterviewRemind' }), type: 'info' },
    { value: 'ta-owner-digest', description: formatMessage({ id: 'enumLoader.taskTypeTaOwnerDigest' }), type: 'info' },
    { value: 'position-ai-analysis', description: formatMessage({ id: 'enumLoader.taskTypePositionAiAnalysis' }), type: 'info' },
    { value: 'position-analysis-review', description: formatMessage({ id: 'enumLoader.taskTypePositionAnalysisReview' }), type: 'info' },
    { value: 'assessment-profile-review', description: formatMessage({ id: 'enumLoader.taskTypeAssessmentProfileReview' }), type: 'info' },
    { value: 'sms', description: formatMessage({ id: 'enumLoader.taskTypeSms' }), type: 'info' },
    { value: 'search', description: formatMessage({ id: 'enumLoader.taskTypeSearch' }), type: 'info' }
  ];
};

export default taskType;
