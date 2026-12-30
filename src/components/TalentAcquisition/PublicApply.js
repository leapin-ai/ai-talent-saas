import { App, Flex } from 'antd';
import { useSearchParams } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import withLocale from './withLocale';
import { fileIdOf } from './constants';

const PublicApply = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset', 'components-core:InfoPage']
})(
  withLocale(({ remoteModules }) => {
    const [FormInfo, usePreset, InfoPage] = remoteModules;
    const { Form, SubmitButton } = FormInfo;
    const { Input, Upload, PhoneNumber } = FormInfo.fields;
    const { Content } = InfoPage;
    const { ajax, apis } = usePreset();
    const uploadResume = ({ file }) => ajax.postForm({ url: apis.talentSaas.public.ta.upload.url, params: { code }, data: { file } });
    const { formatMessage } = useIntl();
    const { message } = App.useApp();
    const [params] = useSearchParams();
    const code = params.get('code');
    const { data } = useFetch(code ? Object.assign({}, apis.talentSaas.public.ta.job, { params: { code } }) : { auto: false });

    return (
      <Page title={data?.job?.name || formatMessage({ id: 'applyTitle' })}>
        <InfoPage>
          <InfoPage.Part title={formatMessage({ id: 'jobs' })}>
            <Content
              list={[
                { label: formatMessage({ id: 'department' }), content: data?.job?.department || '-' },
                { label: formatMessage({ id: 'location' }), content: data?.job?.location || '-' },
                { label: formatMessage({ id: 'jd' }), content: data?.job?.jd || '-' }
              ]}
            />
          </InfoPage.Part>
        </InfoPage>
        <Form
          onSubmit={async values => {
            if (!String(values.email || '').trim() && !String(values.phone || '').trim()) {
              message.error(formatMessage({ id: 'inviteNeedContact' }));
              return false;
            }
            const resumeFileId = fileIdOf(values.resume);
            if (resumeFileId) {
              await ajax(Object.assign({}, apis.talentSaas.public.ta.parseResume, { data: { code, id: resumeFileId } }));
            }
            const { data: resData } = await ajax(Object.assign({}, apis.talentSaas.public.ta.apply, { data: { code, name: values.name, email: values.email, phone: values.phone, resumeFileId } }));
            if (resData.code !== 0) {
              // ajax errorHandler 已提示，勿再 toast
              return false;
            }
            message.success(formatMessage({ id: 'applySuccess' }));
          }}
        >
          <Flex vertical gap={12}>
            <FormInfo
              list={[
                <Input name="name" label={formatMessage({ id: 'name' })} rule="REQ" />,
                <Input name="email" label={formatMessage({ id: 'email' })} rule="EMAIL" />,
                <PhoneNumber name="phone" label={formatMessage({ id: 'phone' })} format="string" />,
                <Upload name="resume" label={formatMessage({ id: 'resume' })} block onUpload={uploadResume} />
              ]}
            />
            <SubmitButton type="primary">{formatMessage({ id: 'applySubmit' })}</SubmitButton>
          </Flex>
        </Form>
      </Page>
    );
  })
);

export default PublicApply;
