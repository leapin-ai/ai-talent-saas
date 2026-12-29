import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import MailSubject from './MailSubjectField';
import style from './style.module.scss';

const mailLanguage = language => (String(language || '').startsWith('en') ? 'en-US' : 'zh-CN');

const MailTemplateEditor = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset', 'components-thirdparty:TemplateEditor']
})(({ remoteModules, language, jobName, locked, hint, preview }) => {
  const [FormInfo, usePreset, TemplateEditor] = remoteModules;
  const { useFormContext } = FormInfo;
  const { openApi, formData } = useFormContext();
  const { apis } = usePreset();
  const { formatMessage, locale } = useIntl();
  const lang = mailLanguage(language || locale);
  const english = lang === 'en-US';
  const { data } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.mailTemplate, { params: { language: lang } }));
  const [ready, setReady] = useState(false);
  const variables = useMemo(
    () => [
      { name: 'candidateName', label: formatMessage({ id: 'mailVarCandidate' }) },
      { name: 'jobName', label: formatMessage({ id: 'mailVarJob' }) },
      { name: 'companyName', label: formatMessage({ id: 'mailVarCompany' }) },
      { name: 'scheduledAt', label: formatMessage({ id: 'mailVarTime' }) },
      { name: 'interviewType', label: formatMessage({ id: 'interviewType' }) },
      { name: 'location', label: formatMessage({ id: 'mailVarLocation' }) },
      { name: 'meetingUrl', label: formatMessage({ id: 'mailVarMeetingUrl' }) },
      { name: 'themeColor', label: formatMessage({ id: 'mailVarTheme' }) }
    ],
    [formatMessage]
  );
  const subjectVariables = useMemo(() => variables.filter(item => item.name !== 'themeColor'), [variables]);
  const previewData = useMemo(
    () =>
      Object.assign(
        {
          themeColor: data?.themeColor || '#4183F0',
          companyName: data?.companyName || '',
          candidateName: english ? 'Alex' : '张三',
          jobName: String(jobName || formData.name || '').trim() || formatMessage({ id: 'mailPreviewJob' }),
          scheduledAt: english ? 'To be confirmed' : '待定',
          interviewType: english ? 'On-site' : '现场面试',
          location: english ? 'To be confirmed' : '待定',
          meetingUrl: ''
        },
        preview
      ),
    [data, english, formData.name, formatMessage, jobName, preview]
  );

  useLayoutEffect(() => {
    if (!data?.html) {
      return;
    }
    if (!String(formData.humanHtml || '').trim()) {
      openApi.setFields(
        [
          { name: 'humanSubject', value: String(formData.humanSubject || '').trim() || data.subject || '' },
          { name: 'humanHtml', value: data.html }
        ],
        { runValidate: false }
      );
    }
    setReady(true);
  }, [data, formData.humanHtml, formData.humanSubject, openApi]);

  useEffect(() => {
    if (!ready || !data?.html || String(formData.humanHtml || '').trim()) {
      return;
    }
    openApi.setFields(
      [
        { name: 'humanSubject', value: String(formData.humanSubject || '').trim() || data.subject || '' },
        { name: 'humanHtml', value: data.html }
      ],
      { runValidate: false }
    );
  }, [ready, data, formData.humanHtml, formData.humanSubject, openApi]);

  if (!data || !data.html) {
    return <div className={style.wizardEmpty}>{formatMessage({ id: data ? 'mailTemplateMissing' : 'mailTemplateLoading' })}</div>;
  }
  if (!ready) {
    return <div className={style.wizardEmpty}>{formatMessage({ id: 'mailTemplateLoading' })}</div>;
  }

  return (
    <div className={style.mailEditor}>
      <div className={style.wizardHint}>{hint || formatMessage({ id: 'mailTemplateEditTip' })}</div>
      {data.customized ? <div className={style.wizardHint}>{formatMessage({ id: 'mailTemplateCustomized' })}</div> : null}
      <FormInfo
        column={1}
        list={[
          <MailSubject key="humanSubject" name="humanSubject" label={formatMessage({ id: 'mailSubject' })} rule="REQ LEN-0-500" variables={subjectVariables} disabled={!!locked} />,
          <TemplateEditor
            key="humanHtml"
            name="humanHtml"
            label={formatMessage({ id: 'mailBody' })}
            rule="REQ"
            variables={variables}
            previewData={previewData}
            subject={formData.humanSubject || data.subject}
            loop={false}
            readOnly={!!locked}
            height={360}
          />
        ]}
      />
    </div>
  );
});

export default MailTemplateEditor;
