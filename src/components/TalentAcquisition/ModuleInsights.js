import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import withLocale from './withLocale';
import { FILTER_STAGES, STAGE_LABEL } from './constants';

const ModuleInsights = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:InfoPage']
})(
  withLocale(({ remoteModules, mode, guard }) => {
    const [usePreset, InfoPage] = remoteModules;
    const { Content } = InfoPage;
    const { apis } = usePreset();
    const { formatMessage } = useIntl();
    const { data } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.insights));
    const title = formatMessage({ id: mode === 'ai' ? 'aiResults' : 'hiringHealth' });

    const page = (
      <Page title={title}>
        <InfoPage>
          <InfoPage.Part title={title}>
            <Content
              list={
                mode === 'ai'
                  ? [
                      { label: formatMessage({ id: 'avgScore' }), content: data?.scores?.avg ?? '-' },
                      { label: formatMessage({ id: 'softScore' }), content: data?.scores?.soft ?? '-' },
                      { label: formatMessage({ id: 'hardScore' }), content: data?.scores?.hard ?? '-' },
                      { label: formatMessage({ id: 'oralScore' }), content: data?.scores?.oral ?? '-' },
                      { label: formatMessage({ id: 'reports' }), content: data?.usage?.reports ?? 0 },
                      { label: formatMessage({ id: 'risk' }), content: data?.riskCount ?? 0 },
                      { label: formatMessage({ id: 'antiCheat' }), content: data?.antiCheat?.suspects ?? '-' }
                    ]
                  : [
                      { label: formatMessage({ id: 'openJobs' }), content: data?.kpis?.openJobs ?? 0 },
                      { label: formatMessage({ id: 'newCandidates30d' }), content: data?.kpis?.newCandidates30d ?? 0 },
                      { label: formatMessage({ id: 'weekCompleted' }), content: data?.kpis?.weekCompleted ?? 0 },
                      { label: formatMessage({ id: 'timeToHire' }), content: data?.timeToHireDays ?? '-' },
                      { label: formatMessage({ id: 'hired' }), content: data?.hired ?? 0 },
                      { label: formatMessage({ id: 'screeningPassed' }), content: data?.screening?.passed ?? 0 },
                      { label: formatMessage({ id: 'screeningFailed' }), content: data?.screening?.failed ?? 0 }
                    ]
              }
            />
          </InfoPage.Part>
          <InfoPage.Part title={formatMessage({ id: 'funnel' })}>
            <Content list={FILTER_STAGES.map(stage => ({ label: formatMessage({ id: STAGE_LABEL[stage] }), content: data?.funnel?.[stage] ?? 0 }))} />
          </InfoPage.Part>
          {mode === 'ai' ? (
            <InfoPage.Part title={formatMessage({ id: 'bigFive' })}>
              <Content list={data?.bigFive ? Object.entries(data.bigFive).map(([key, value]) => ({ label: key, content: String(value) })) : [{ label: formatMessage({ id: 'bigFive' }), content: '-' }]} />
            </InfoPage.Part>
          ) : (
            <InfoPage.Part title={formatMessage({ id: 'channels' })}>
              <Content list={(data?.channels || []).map(item => ({ label: item.name, content: `${item.count} / ${item.hired}` }))} />
            </InfoPage.Part>
          )}
        </InfoPage>
      </Page>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default ModuleInsights;
