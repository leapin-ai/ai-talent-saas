import { useRef, useState } from 'react';
import { App } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import { useNavigate } from 'react-router-dom';
import withLocale from './withLocale';
import { FILTER_STAGES, STAGE_LABEL } from './constants';
import { interviewDoneFilterOf, interviewState, isReportFailed } from './helpers';
import BatchUpload from './BatchUpload';
import { openInviteModal } from './InviteCandidate';
import createCandidateActions from './candidateActions';
import candidateColumns from './candidateColumns';
import style from './style.module.scss';

const Candidates = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:TablePage', 'components-core:Filter', 'components-core:FormInfo', 'components-core:FormInfo@useFormModal', 'components-core:Modal@useConfirmModal']
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [usePreset, TablePage, Filter, FormInfo, useFormModal, useConfirmModal] = remoteModules;
    const { SuperSelectFilterItem } = Filter.fields;
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const { ajax, apis } = usePreset();
    const { message } = App.useApp();
    const formModal = useFormModal();
    const confirmModal = useConfirmModal();
    const tableRef = useRef(null);
    const [filterValue, setFilterValue] = useState([]);
    const [listKey, setListKey] = useState(0);
    const doneFilter = interviewDoneFilterOf(formatMessage);
    const showReadyReports = () => {
      setFilterValue(doneFilter.value);
      // TablePage 受控 filter.value 变更不会触发 reload，需重挂载
      setListKey(key => key + 1);
    };
    const [batchOpen, setBatchOpen] = useState(false);
    const { data, reload } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.applicationList, { params: { currentPage: 1, perPage: 100 } }));
    const readyReports = (data?.pageData || []).filter(item => interviewState(item) === 'done' && !isReportFailed(item)).length;
    const taApis = apis.talentSaas.tenant.ta;
    const post = async (api, data) => {
      const { data: resData } = await ajax(Object.assign({}, api, { data }));
      return resData.code === 0 ? resData.data : null;
    };
    const submitInvite = async (api, data) => {
      const result = await post(api, data);
      if (result) {
        tableRef.current?.reload();
        reload();
        if (result.screeningFailed) {
          message.warning(formatMessage({ id: 'batchScreeningFailed' }));
        }
      }
      return result;
    };
    const actionsOf = createCandidateActions({
      formModal,
      confirmModal,
      FormInfo,
      formatMessage,
      message,
      ajax,
      apis: taApis,
      uploadFile: apis.file.upload,
      onChanged: () => {
        tableRef.current?.reload();
        reload();
      },
      onEditResume: item => navigate(`${baseUrl}/candidates/${item.id}?tab=resume`)
    });
    const inviteProps = { formModal, confirmModal, formatMessage, message, jobListApi: taApis.jobList };
    const buttonProps = {
      showLength: 2,
      list: [
        {
          type: 'primary',
          children: formatMessage({ id: 'invite' }),
          onClick: () =>
            openInviteModal({
              ...inviteProps,
              uploadFile: apis.file.upload,
              parseResume: fileId => post(taApis.parseResume, { id: fileId }),
              onInvite: data => submitInvite(taApis.invite, data)
            })
        },
        {
          children: formatMessage({ id: 'batchInvite' }),
          onClick: () => setBatchOpen(true)
        }
      ]
    };

    const page = (
      <Page title={formatMessage({ id: 'candidates' })} buttonProps={buttonProps}>
        <div className={`${style.page} ${style.candidateTable}`}>
          {readyReports ? (
            <div className={style.banner}>
              <span>{formatMessage({ id: 'reportsReady' }, { count: readyReports })}</span>
              <button type="button" className={style.ghostBtn} onClick={showReadyReports}>
                {formatMessage({ id: 'lookReports' })}
              </button>
            </div>
          ) : null}
          <TablePage
            key={listKey}
            ref={tableRef}
            {...apis.talentSaas.tenant.ta.applicationList}
            name="ta-candidates"
            rowKey="id"
            pagination={{ paramsType: 'params' }}
            search={{ name: 'keyword', label: formatMessage({ id: 'searchCandidate' }), placeholder: formatMessage({ id: 'searchCandidate' }) }}
            filter={{
              value: filterValue,
              onChange: setFilterValue,
              list: [
                {
                  type: SuperSelectFilterItem,
                  props: {
                    name: 'stage',
                    label: formatMessage({ id: 'stage' }),
                    single: true,
                    options: FILTER_STAGES.map(value => ({ value, label: formatMessage({ id: STAGE_LABEL[value] }) }))
                  }
                },
                {
                  type: SuperSelectFilterItem,
                  props: { name: 'interview', label: doneFilter.label, single: true, options: [doneFilter.option] }
                }
              ],
              mapFilterValue: value => ({
                filter: Filter.getFilterValue(value)
              })
            }}
            columns={candidateColumns({ formatMessage, showJob: true, onOpen: item => navigate(`${baseUrl}/candidates/${item.id}`), actionsOf })}
          />
        </div>
        {batchOpen ? (
          <BatchUpload
            jobListApi={taApis.jobList}
            uploadFile={apis.file.upload}
            parseResume={data => post(taApis.batchParse, data)}
            checkItems={data => post(taApis.batchCheck, data)}
            submitItems={data => post(taApis.batchInvite, data)}
            onChanged={() => {
              tableRef.current?.reload();
              reload();
            }}
            onClose={() => setBatchOpen(false)}
          />
        ) : null}
      </Page>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default Candidates;
