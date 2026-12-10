import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { Empty, Flex } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { Page } from '@kne/system-layout';
import { applyAiInterviewRemote } from '../../preset';
import PageSpin from '../../commons/PageSpin';
import withLocale from './withLocale';
import style from './style.module.scss';

const OverviewCards = ({ project, report }) => {
  const { formatMessage } = useIntl();
  const projectId = String(project.id);
  const view = (report?.projects || []).find(item => item.projectId === projectId) || {};
  return (
    <div className={style['report-section']}>
      <div className={style['section-title']} style={{ fontSize: 16, marginBottom: 16 }}>
        {formatMessage({ id: 'overview' })}
      </div>
      <div className={style['overview-cards']}>
        <div className={style['overview-card']}>
          <div className={style['overview-value']} style={{ fontSize: 18 }}>
            {project.name}
          </div>
          <div className={style['muted']}>{formatMessage({ id: 'reviewProjectName' })}</div>
        </div>
        <div className={style['overview-card']}>
          <div className={style['overview-value']}>{view.memberCount ?? 0}</div>
          <div className={style['muted']}>{formatMessage({ id: 'participantsCount' })}</div>
        </div>
        <div className={style['overview-card']}>
          <div className={style['overview-value']}>{view.reportCount ?? 0}</div>
          <div className={style['muted']}>{formatMessage({ id: 'completedCount' })}</div>
        </div>
      </div>
    </div>
  );
};

/** 与旧版报告一致：九宫格 → 维度分析 → 员工矩阵 → 人才画像 */
const REPORT_SECTION_ORDER = ['grid', 'skill', 'org', 'density'];

/** 嵌入 AI 面试盘点概览（不含顶部进度条，概况沿用本页旧版卡片） */
const InventoryOverviewView = createWithRemoteLoader({
  modules: ['ai-interview-flowup:ComponentPreset', 'ai-interview-flowup:InventoryOverview', 'components-core:Global@useGlobalValue']
})(({ remoteModules, project, apiHost, apiProxy, sectionLabels }) => {
  const [ComponentPreset, InventoryOverview, useGlobalValue] = remoteModules;
  const hostThemeToken = useGlobalValue('themeToken');
  return (
    <ComponentPreset apiHost={apiHost} apiProxy={apiProxy} themeToken={hostThemeToken}>
      <InventoryOverview data={project} embedded sectionOrder={REPORT_SECTION_ORDER} sectionLabels={sectionLabels} />
    </ComponentPreset>
  );
});

const Report = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, guard }) => {
    const [usePreset] = remoteModules;
    const { apis } = usePreset();
    const { formatMessage, locale } = useIntl();
    const { id } = useParams();
    const api = apis.talentSaas.tenant.talentReview;
    const { data: viewData, isComplete: viewReady } = useFetch(Object.assign({}, api.projectReportView, { params: { id } }));
    const { data: report } = useFetch(Object.assign({}, api.projectReport, { params: { id, locale } }));
    const remoteApplied = useMemo(
      () => !!viewData?.remote && applyAiInterviewRemote({ cdnUrl: viewData.remote.url, version: viewData.remote.version }),
      [viewData]
    );
    const apiProxy = api.aiInterviewProxy?.url;
    const project = viewData?.project;

    const renderBody = () => {
      if (!viewReady) {
        return <PageSpin />;
      }
      if (!project) {
        return <Empty description={formatMessage({ id: 'noReportData' })} />;
      }
      if (!remoteApplied || !apiProxy) {
        return <Empty description={formatMessage({ id: 'reportRemoteNotReady' })} />;
      }
      const sectionLabels = {
        grid: { title: formatMessage({ id: 'talentGrid' }), desc: formatMessage({ id: 'talentGridDesc' }) },
        skill: { title: formatMessage({ id: 'dimensionAnalysis' }), desc: formatMessage({ id: 'dimensionAnalysisDesc' }) },
        org: { title: formatMessage({ id: 'orgMatrix' }) },
        density: { title: formatMessage({ id: 'portrait' }) }
      };
      return (
        <Flex vertical gap={12}>
          <OverviewCards project={project} report={report} />
          <InventoryOverviewView
            key={`${viewData.remote.url}|${viewData.remote.version}`}
            project={project}
            apiHost={viewData.apiHost}
            apiProxy={apiProxy}
            sectionLabels={sectionLabels}
          />
        </Flex>
      );
    };

    return guard(
      <Page title={formatMessage({ id: 'reportTitle' })} back>
        {renderBody()}
      </Page>
    );
  })
);

export default Report;
