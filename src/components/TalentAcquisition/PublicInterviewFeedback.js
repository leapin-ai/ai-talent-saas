import { useEffect, useState } from 'react';
import { ConfigProvider, Flex, Result, Spin } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import { useSearchParams } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { ResultCard } from '@kne/system-layout';
import InterviewFeedbackFields, { interviewRangeText } from './InterviewFeedbackFields';
import withLocale from './withLocale';
import style from './style.module.scss';

/** 文案取自外层 SetGlobal 设置的语言，所以必须渲染在它的子树里 */
const FeedbackContent = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo']
})(
  withLocale(({ remoteModules, onLocale }) => {
    const [usePreset, FormInfo] = remoteModules;
    const { Form, SubmitButton } = FormInfo;
    const { ajax, apis } = usePreset();
    const { formatMessage } = useIntl();
    const [searchParams] = useSearchParams();
    const code = searchParams.get('code') || '';
    const publicApis = apis.talentSaas.public.ta;
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(!!code);

    useEffect(() => {
      if (!code) {
        return;
      }
      ajax(Object.assign({}, publicApis.interviewFeedbackDetail, { params: { code } }))
        .then(({ data }) => {
          if (data.code === 0) {
            setDetail(data.data);
            onLocale(data.data.language);
          }
        })
        .catch(() => {})
        .finally(() => setLoading(false));
      // 只随短码加载一次；ajax / apis 引用变化不应重置已填内容
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [code]);

    if (loading) {
      return (
        <Flex align="center" justify="center" className={style.feedbackPage}>
          <Spin size="large" />
        </Flex>
      );
    }
    if (!detail) {
      return (
        <Flex justify="center" className={style.feedbackPage}>
          <ResultCard.Error width={560} title={formatMessage({ id: 'feedbackInvalidTitle' })} description={formatMessage({ id: 'feedbackInvalidDesc' })} />
        </Flex>
      );
    }

    const facts = [
      ['name', detail.candidateName],
      ['feedbackJob', detail.jobName],
      ['cardInterviewTime', interviewRangeText(detail)],
      ['interviewType', formatMessage({ id: detail.type === 'remote' ? 'interviewRemote' : 'interviewOnsite' })]
    ];
    return (
      <div className={style.feedbackPage}>
        <main className={style.feedbackCard}>
          {detail.companyName ? <div className={style.cellNote}>{detail.companyName}</div> : null}
          <h1 className={style.feedbackHeading}>{formatMessage({ id: 'feedbackTitle' })}</h1>
          <dl className={style.profileFacts}>
            {facts.map(([id, value]) => (
              <div key={id}>
                <dt>{formatMessage({ id })}</dt>
                <dd>{value || '-'}</dd>
              </div>
            ))}
          </dl>
          {detail.submitted ? (
            <Result status="success" title={formatMessage({ id: 'feedbackSubmittedTitle' })} subTitle={formatMessage({ id: 'feedbackSubmittedDesc' })} />
          ) : (
            <Form
              className={style.feedbackForm}
              onSubmit={async values => {
                const { data } = await ajax(Object.assign({}, publicApis.interviewFeedbackSubmit, { data: { code, result: values.result, rating: values.rating || 0, content: values.content } }));
                if (data.code !== 0) {
                  // ajax errorHandler 已提示，勿再 toast
                  return false;
                }
                setDetail(prev => Object.assign({}, prev, { submitted: true }));
              }}
            >
              <InterviewFeedbackFields />
              <SubmitButton type="primary" size="large" block>
                {formatMessage({ id: 'feedbackSubmit' })}
              </SubmitButton>
            </Form>
          )}
        </main>
      </div>
    );
  })
);

/** 免登录面试反馈：短链只能打开这一场面试的表单，不建立登录态 */
const PublicInterviewFeedback = createWithRemoteLoader({
  modules: ['components-core:Global@SetGlobal']
})(({ remoteModules }) => {
  const [SetGlobal] = remoteModules;
  const [locale, setLocale] = useState('zh-CN');
  return (
    <SetGlobal globalKey="locale" value={locale}>
      <ConfigProvider locale={locale === 'en-US' ? enUS : zhCN}>
        <FeedbackContent onLocale={setLocale} />
      </ConfigProvider>
    </SetGlobal>
  );
});

export default PublicInterviewFeedback;
