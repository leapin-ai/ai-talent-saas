import { useState } from 'react';
import { App } from 'antd';
import { useNavigate, useParams } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import withLocale from './withLocale';
import JobFields from './JobFields';
import { jobFormData, jobPayloadOf, optionList } from './constants';

const JobForm = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [FormInfo, usePreset] = remoteModules;
    const { Form, SubmitButton } = FormInfo;
    const { ajax, apis } = usePreset();
    const { formatMessage } = useIntl();
    const { message } = App.useApp();
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = !!id;
    const { data } = useFetch(isEdit ? Object.assign({}, apis.talentSaas.tenant.ta.jobDetail, { params: { id } }) : { loader: () => ({}) });
    const { data: models } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.modelList, { params: { perPage: 100 } }));
    const { data: digitals } = useFetch(apis.talentSaas.tenant.ta.digitalList);
    const [parsing, setParsing] = useState(false);

    const parseJd = async jd => {
      setParsing(true);
      try {
        const { data: resData } = await ajax(Object.assign({}, apis.talentSaas.tenant.ta.parseJd, { data: { jd } }));
        if (resData.code !== 0) {
          // ajax errorHandler 已提示，勿再 toast
          return null;
        }
        return resData.data;
      } finally {
        setParsing(false);
      }
    };

    const page = (
      <Page back title={formatMessage({ id: isEdit ? 'edit' : 'newJob' })}>
        <Form
          key={isEdit ? data?.id || 'loading' : 'create'}
          data={jobFormData(isEdit ? data : null)}
          onSubmit={async values => {
            const api = isEdit ? apis.talentSaas.tenant.ta.jobSave : apis.talentSaas.tenant.ta.jobCreate;
            const { data: resData } = await ajax(Object.assign({}, api, { data: jobPayloadOf(values, id) }));
            if (resData.code !== 0) {
              // ajax errorHandler 已提示，勿再 toast
              return false;
            }
            message.success(formatMessage({ id: 'save' }));
            navigate(`${baseUrl}/jobs/${resData.data.id}?tab=setup`);
          }}
        >
          <JobFields FormInfo={FormInfo} apis={apis} modelOptions={optionList(models)} digitalOptions={optionList(digitals)} locked={!!data?.locked} parsing={parsing} onParseJd={parseJd} />
          <SubmitButton type="primary">{formatMessage({ id: 'save' })}</SubmitButton>
        </Form>
      </Page>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default JobForm;
