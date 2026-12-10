import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { App, Button, Flex, Tabs, Tooltip } from 'antd';
import { EditOutlined, FileTextOutlined, StopOutlined, UserAddOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import Fetch from '@kne/react-fetch';
import { Page } from '@kne/system-layout';
import dayjs from 'dayjs';
import get from 'lodash/get';
import withLocale from './withLocale';
import { SectionCard, StatusTag } from './common';
import InfoFields from './InfoFields';
import StepAssessment from './ProjectCreate/StepAssessment';
import { getDimensionList, getProjectStatus } from './constants';
import { DimensionInfo, ObjectInfo } from './ProjectReadonly';
import { ParticipantsPanel, isProjectNotEnded } from './Participants';
import { useApiAction } from './useApiAction';
import PageSpin from '../../commons/PageSpin';
import style from './style.module.scss';

const DETAIL_TABS = ['info', 'object', 'dimension', 'assessment', 'participants'];
const DEFAULT_DETAIL_TAB = 'info';

const toPercent = value => Math.round(Number(value || 0) * 100);

const tabFromSearch = searchParams => {
  const raw = searchParams.get('tab');
  return DETAIL_TABS.includes(raw) ? raw : DEFAULT_DETAIL_TAB;
};

const InfoReadonly = createWithRemoteLoader({
  modules: ['components-core:FormInfo@Form']
})(({ remoteModules, project }) => {
  const [Form] = remoteModules;
  const setting = project.setting || {};
  return (
    <Form
      data={{
        name: project.name,
        period: project.startTime && project.endTime ? [dayjs(project.startTime), dayjs(project.endTime)] : undefined,
        reviewPeriod:
          setting.options?.reviewPeriod?.startTime && setting.options?.reviewPeriod?.endTime
            ? [dayjs(setting.options.reviewPeriod.startTime), dayjs(setting.options.reviewPeriod.endTime)]
            : undefined,
        language: project.language,
        owner: setting.owner ? { id: setting.owner.id, name: setting.owner.name } : undefined,
        description: project.description
      }}
    >
      <InfoFields disabled />
    </Form>
  );
});

const Detail = ({ project, baseUrl, reload, usePreset, canInvite, canEdit, canViewPosition }) => {
  const { formatMessage, locale } = useIntl();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { modal } = App.useApp();
  const [run, loading] = useApiAction(usePreset);
  const { apis } = usePreset();
  const tab = tabFromSearch(searchParams);
  const setting = project.setting || {};
  const status = getProjectStatus(project);
  const nineSquareGrid = setting.nineSquareGrid || {};

  const setTab = nextTab => {
    const key = DETAIL_TABS.includes(nextTab) ? nextTab : DEFAULT_DETAIL_TAB;
    const next = new URLSearchParams(searchParams);
    if (key === DEFAULT_DETAIL_TAB) {
      next.delete('tab');
    } else {
      next.set('tab', key);
    }
    // 同页 Tab 切换用 replace，避免返回键只在 Tab 间打转
    setSearchParams(next, { replace: true });
  };

  const endReview = () =>
    modal.confirm({
      title: formatMessage({ id: 'endReviewConfirm' }),
      onOk: async () => {
        const result = await run(apis.talentSaas.tenant.talentReview.projectStatus, { id: project.id, status: 'closed' }, formatMessage({ id: 'endReviewSuccess' }));
        result && reload();
      }
    });

  const startReview = async () => {
    const result = await run(apis.talentSaas.tenant.talentReview.projectStatus, { id: project.id, status: 'open' }, formatMessage({ id: 'startReviewSuccess' }));
    result && reload();
  };

  // 多操作走 Page buttonProps（通用方案）：主操作露在前，「更多」在右侧；勿用 extra 自拼 ButtonGroup
  const showStart = canEdit && status === 'draft';
  const showInvite = canInvite && isProjectNotEnded(project);
  const buttonProps = {
    showLength: (showStart ? 1 : 0) + (showInvite ? 1 : 0),
    list: [
      showStart
        ? {
            type: 'primary',
            children: formatMessage({ id: 'startReview' }),
            loading,
            onClick: startReview
          }
        : null,
      showInvite
        ? {
            type: 'primary',
            children: formatMessage({ id: 'addParticipant' }),
            icon: <UserAddOutlined />,
            onClick: () => navigate(`${baseUrl}/projects/${project.id}/invite`)
          }
        : null,
      {
        children: formatMessage({ id: 'viewReport' }),
        icon: <FileTextOutlined />,
        onClick: () => navigate(`${baseUrl}/projects/${project.id}/report`)
      },
      project.status === 'open'
        ? {
            children: formatMessage({ id: 'endReview' }),
            icon: <StopOutlined />,
            loading,
            onClick: endReview
          }
        : null
    ].filter(Boolean)
  };

  return (
    <Page
      title={
        <Flex align="center" gap={8}>
          {project.name}
          <StatusTag status={status} />
        </Flex>
      }
      back
      buttonProps={buttonProps}
    >
      <div className={style['page']}>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          tabBarExtraContent={
            canEdit ? (
              <Tooltip title={formatMessage({ id: status === 'draft' ? 'editProject' : 'editOnlyDraft' })}>
                <Button
                  type="text"
                  icon={<EditOutlined />}
                  disabled={status !== 'draft'}
                  onClick={() => navigate(`${baseUrl}/projects/${project.id}/edit`, { replace: true })}
                />
              </Tooltip>
            ) : null
          }
          items={[
            { key: 'info', label: formatMessage({ id: 'stepReviewInfo' }) },
            { key: 'object', label: formatMessage({ id: 'stepObjectInfo' }) },
            { key: 'dimension', label: formatMessage({ id: 'stepReviewDimension' }) },
            { key: 'assessment', label: formatMessage({ id: 'stepAssessmentSetting' }) },
            { key: 'participants', label: formatMessage({ id: 'participants' }) }
          ]}
        />
        {tab === 'info' ? (
          <div className={style['card']}>
            <InfoReadonly project={project} />
          </div>
        ) : null}
        {tab === 'object' ? (
          <SectionCard title={formatMessage({ id: 'reviewObjectInfo' })}>
            <ObjectInfo setting={setting} />
          </SectionCard>
        ) : null}
        {tab === 'dimension' ? (
          <SectionCard>
            <DimensionInfo project={project} />
          </SectionCard>
        ) : null}
        {tab === 'assessment' ? (
          <StepAssessment
            readOnly
            locale={locale}
            performance={{
              enable: setting.enablePerformance !== false,
              scoreScale: Number(setting.scoreScale) === 5 ? 5 : 100
            }}
            dimensionTypes={getDimensionList(project).map(item => item.type)}
            value={{
              enableManualScore: !!setting.enableManualScore,
              ai: toPercent(get(setting, 'scoreSourceWeight.ai', 1)),
              manual: toPercent(get(setting, 'scoreSourceWeight.manual', 0)),
              superior: toPercent(get(setting, 'manualRoleWeight.superior')),
              peer: toPercent(get(setting, 'manualRoleWeight.peer')),
              hr: toPercent(get(setting, 'manualRoleWeight.hr'), 0),
              gridType: Number(nineSquareGrid.type) === 4 ? 4 : 9,
              nineSquareGrid
            }}
          />
        ) : null}
        {tab === 'participants' ? (
          <ParticipantsPanel project={project} baseUrl={baseUrl} canInvite={canInvite} canViewPosition={canViewPosition} />
        ) : null}
      </div>
    </Page>
  );
};

const ProjectDetail = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:Permissions@usePermissionsPass']
})(
  withLocale(({ remoteModules, baseUrl, permissions, guard }) => {
    const [usePreset, usePermissionsPass] = remoteModules;
    const { apis } = usePreset();
    const { id } = useParams();
    const canInvite = usePermissionsPass({ request: permissions.talentReviewInvite });
    const canEdit = usePermissionsPass({ request: permissions.talentReviewCreate });
    const canViewPosition = usePermissionsPass({ request: [...(permissions.positionManagement || []), ...(permissions.marketPosition || [])] });
    return guard(
      <Fetch
        {...apis.talentSaas.tenant.talentReview.projectDetail}
        params={{ id }}
        loading={<PageSpin />}
        render={({ data, refresh }) => (
          <Detail
            project={data}
            baseUrl={baseUrl}
            reload={refresh}
            usePreset={usePreset}
            canInvite={canInvite}
            canEdit={canEdit}
            canViewPosition={canViewPosition}
            permissions={permissions}
          />
        )}
      />
    );
  })
);

export default ProjectDetail;
