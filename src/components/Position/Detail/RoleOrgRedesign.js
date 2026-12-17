import { useEffect, useState } from 'react';
import { Empty, Spin } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import withTenantLocale from '@components/TenantAdmin/withLocale';
import RoleSimilarityMap from '@components/TenantAdmin/ReadinessFlow/RoleSimilarityMap';
import detailStyle from './style.module.scss';

/**
 * 组织重设计：岗位相似度分析结果（与后台任务 role_similarity 同图）
 */
const RoleOrgRedesign = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withTenantLocale(({ remoteModules, positionId, positionName = '', similarityEdgesApi }) => {
    const [usePreset] = remoteModules;
    const { ajax, apis: presetApis } = usePreset();
    const { formatMessage } = useIntl();
    const [loading, setLoading] = useState(true);
    const [payload, setPayload] = useState(null);

    const listApi = similarityEdgesApi || presetApis?.talentSaas?.tenant?.position?.similarityEdges;

    const tr = (id, values) => formatMessage({ id: `tenantAdmin.readiness.result.${id}`, defaultMessage: id }, values);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!listApi || !positionId) {
          if (!cancelled) {
            setPayload({ edges: [], sourceName: positionName });
            setLoading(false);
          }
          return;
        }
        setLoading(true);
        try {
          const { data: resData } = await ajax(
            Object.assign({}, listApi, {
              params: { positionId: String(positionId) }
            })
          );
          if (cancelled) {
            return;
          }
          if (resData?.code === 0 && resData.data) {
            setPayload(resData.data);
          } else {
            setPayload({ edges: [], sourceName: positionName });
          }
        } catch (e) {
          if (!cancelled) {
            setPayload({ edges: [], sourceName: positionName });
          }
        } finally {
          if (!cancelled) {
            setLoading(false);
          }
        }
      };
      load();
      return () => {
        cancelled = true;
      };
    }, [ajax, listApi, positionId, positionName]);

    if (loading) {
      return <Spin />;
    }

    const edges = Array.isArray(payload?.edges) ? payload.edges : [];
    if (!edges.length) {
      return (
        <div className={detailStyle['tab-empty']}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tr('similarityEmpty')} />
        </div>
      );
    }

    return <RoleSimilarityMap sourceName={payload?.sourceName || positionName || ''} edges={edges} tr={tr} />;
  })
);

export default RoleOrgRedesign;
