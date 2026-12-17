import TrainingPlanRef from '@components/TrainingPlanRef';

/** 平台 Admin → 租户管理 → 某租户 →「培训计划参考」tab（紧跟「就绪度流程」）。暂不对租户端开放。 */
const TrainingPlanRefTab = ({ tenant }) => {
  const tenantId = tenant?.id;
  if (!tenantId) {
    return null;
  }
  return <TrainingPlanRef key={tenantId} adminTenantId={tenantId} />;
};

export default TrainingPlanRefTab;
