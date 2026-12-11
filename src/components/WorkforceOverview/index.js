import { useCallback, useEffect, useMemo, useState } from 'react';
import { Flex, Spin } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { Page } from '@kne/system-layout';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useNavigate } from 'react-router-dom';
import WorkforceAiMix from '@components/Position/WorkforceAiMix';
import { roundMixPercent } from '@components/Position/aiMixFormat';
import { TENANT_ADMIN_PERMISSIONS } from '@components/TenantAdmin/constants';
import { WorkforceMenuIcon, TalentsMenuIcon } from '@components/TenantAdmin/MenuIcons';
import withLocale from './withLocale';
import OpportunityMetrics from './OpportunityMetrics';
import RoleImpactOverview from './RoleImpactOverview';
import PriorityActions from './PriorityActions';
import style from './style.module.scss';

const resolveDepartment = (item, orgEnums) => {
  if (item.departmentName) {
    return item.departmentName;
  }
  const org = (orgEnums || []).find(target => String(target.value) === String(item.tenantOrgId));
  return org?.description || item.orgName || '-';
};

const WorkforceOverview = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:Permissions', 'components-core:Permissions@usePermissionsPass']
})(
  withLocale(({ remoteModules, baseUrl = '', apis }) => {
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const [usePreset, Permissions, usePermissionsPass] = remoteModules;
    const { ajax } = usePreset();
    const canCreate = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.positionCreate });
    const [roles, setRoles] = useState([]);
    const [aiMixData, setAiMixData] = useState(null);
    const [loading, setLoading] = useState(true);

    const loadRoles = useCallback(async () => {
      if (!apis?.list || !apis?.workforceAiMix) {
        setRoles([]);
        setAiMixData(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        // 全页只打一次 workforce-ai-mix（同参），KPI / 影响气泡 / AI 构成共用
        const [listRes, mixRes] = await Promise.all([
          ajax(
            Object.assign({}, apis.list, {
              params: {
                currentPage: 1,
                perPage: 200,
                // 总览按 readiness 评估完成，不按职位 status=published（排除已关闭）
                filter: { assessmentStatus: 'completed', status: ['draft', 'published'] }
              }
            })
          ),
          ajax(
            Object.assign({}, apis.workforceAiMix, {
              params: {
                tenantOrgIds: '',
                assessmentStatus: 'completed'
              }
            })
          )
        ]);
        const pageData = listRes?.data?.code === 0 ? listRes.data.data : null;
        const pageList = Array.isArray(pageData?.pageData) ? pageData.pageData : Array.isArray(pageData?.list) ? pageData.list : Array.isArray(pageData) ? pageData : [];
        const orgEnums = pageData?.orgEnums || [];
        const mixPayload = mixRes?.data?.code === 0 ? mixRes.data.data || null : null;
        const mixRoles = mixPayload?.roles || [];
        const mixById = new Map(mixRoles.map(item => [String(item.id), item]));
        setAiMixData(mixPayload);

        setRoles(
          pageList.map(item => {
            const mix = mixById.get(String(item.id)) || {};
            const assessed = (mix.automated || 0) + (mix.augmented || 0) + (mix.humanLed || 0);
            const pct = key => (assessed ? roundMixPercent(((mix[key] || 0) / assessed) * 100) : 0);
            return {
              id: item.id,
              name: item.name,
              status: item.status,
              assessmentStatus: item.assessmentStatus,
              changeMagnitude: item.changeMagnitude,
              employeeCount: item.employeeCount ?? mix.employeeCount ?? 0,
              departmentName: resolveDepartment(item, orgEnums),
              capacityRelease: mix.aiEfficiencyGain == null ? null : Number(mix.aiEfficiencyGain),
              readiness: item.readiness == null && item.avgAlignment == null ? null : Number(item.readiness ?? item.avgAlignment),
              impactScore: item.impactScore == null && item.impact_score == null ? null : Number(item.impactScore ?? item.impact_score),
              automatedPercent: pct('automated'),
              aiMix: {
                automated: pct('automated'),
                augmented: pct('augmented'),
                humanLed: pct('humanLed')
              }
            };
          })
        );
      } catch (e) {
        setRoles([]);
        setAiMixData(null);
      } finally {
        setLoading(false);
      }
    }, [ajax, apis?.list, apis?.workforceAiMix]);

    useEffect(() => {
      loadRoles();
    }, [loadRoles]);

    // 多操作必须走 buttonProps：移动端 Page 会 showLength=0 收进「更多」圆钮。
    // 勿用 extra 塞换行按钮组——nav-capsule 固定 40px + overflow:hidden，会上下裁切。
    const buttonProps = useMemo(
      () => ({
        list: [
          {
            type: 'primary',
            icon: <PlusOutlined />,
            children: formatMessage({ id: 'workforceOverview.cta.create' }),
            onClick: () => navigate(`${baseUrl}/strategy/position/create`),
            hidden: !canCreate
          },
          {
            icon: <WorkforceMenuIcon />,
            children: formatMessage({ id: 'workforceOverview.cta.roles' }),
            onClick: () => navigate(`${baseUrl}/strategy/position`)
          },
          {
            icon: <TalentsMenuIcon />,
            children: formatMessage({ id: 'workforceOverview.cta.talents' }),
            onClick: () => navigate(`${baseUrl}/strategy/employee`)
          }
        ]
      }),
      [baseUrl, canCreate, formatMessage, navigate]
    );

    return (
      <Permissions request={TENANT_ADMIN_PERMISSIONS.positionManagement} type="error">
        <Page title={formatMessage({ id: 'workforceOverview.title' })} buttonProps={buttonProps}>
          <Spin spinning={loading}>
            <Flex vertical gap={16} className={style.stack}>
              <OpportunityMetrics apis={apis} aiMixData={aiMixData} />
              <RoleImpactOverview roles={roles} baseUrl={baseUrl} />
              <WorkforceAiMix apis={apis} baseUrl={baseUrl} showTopStrip={false} sharedData={aiMixData} />
              <PriorityActions apis={apis} baseUrl={baseUrl} />
            </Flex>
          </Spin>
        </Page>
      </Permissions>
    );
  })
);

export default WorkforceOverview;
