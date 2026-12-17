import { createWithRemoteLoader } from '@kne/remote-loader';
import TalentProfile from '@components/TalentProfile';
import { MODULE_FEATURE_PERMISSIONS } from './constants';

/**
 * 档案展示：先按模块门禁（员工列表→就绪度，人才市场→成长计划/岗位匹配），
 * 再叠传入的 Card/角色权限。
 */
const TalentProfileWithModules = createWithRemoteLoader({
  modules: ['components-core:Permissions@usePermissionsPass']
})(({ remoteModules, permissions: cardPermissions, hideReadiness: hideReadinessProp, hideGrowthPlan: hideGrowthPlanProp, hideAiRecommend: hideAiRecommendProp, positionPath = 'general/position', ...props }) => {
  const [usePermissionsPass] = remoteModules;
  const hasReadinessModule = usePermissionsPass({ request: MODULE_FEATURE_PERMISSIONS.readiness });
  const hasMarketModule = usePermissionsPass({ request: MODULE_FEATURE_PERMISSIONS.market });

  return (
    <TalentProfile
      {...props}
      positionPath={positionPath}
      hideReadiness={!!hideReadinessProp || !hasReadinessModule}
      hideGrowthPlan={!!hideGrowthPlanProp || !hasMarketModule}
      hideAiRecommend={!!hideAiRecommendProp || !hasMarketModule}
      permissions={cardPermissions}
    />
  );
});

export default TalentProfileWithModules;
