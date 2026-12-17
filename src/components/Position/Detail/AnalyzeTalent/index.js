import React, { useEffect, useMemo, useState } from 'react';
import { Empty, Spin } from 'antd';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useNavigate } from 'react-router-dom';
import withLocale from '../../withLocale';
import RoleTalentActions from '../RoleTalentActions';
import { peopleFromTalentEmployees } from '../talentActionMix';
import { buildRoleActionMix } from '@components/TenantAdmin/ReadinessFlow/readinessPreviewMap';
import detailStyle from '../style.module.scss';

const AnalyzeTalent = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, baseUrl = '', position, employeeListApi }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const positionId = position?.id;
    const [loading, setLoading] = useState(true);
    const [people, setPeople] = useState([]);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!employeeListApi || !positionId) {
          if (!cancelled) {
            setPeople([]);
            setLoading(false);
          }
          return;
        }
        setLoading(true);
        try {
          const { data: resData } = await ajax(
            Object.assign({}, employeeListApi, {
              params: {
                positionId: String(positionId),
                currentPage: 1,
                perPage: 500,
                filter: { withTalentAnalysis: true }
              }
            })
          );
          if (cancelled) {
            return;
          }
          if (resData?.code === 0) {
            setPeople(peopleFromTalentEmployees(resData.data?.pageData || []));
          } else {
            setPeople([]);
          }
        } catch (e) {
          if (!cancelled) {
            setPeople([]);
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
    }, [ajax, employeeListApi, positionId]);

    const actionMix = useMemo(() => {
      const fromOutlook = position?.outlook?.actionMix || position?.outlook?.action_mix;
      if (Array.isArray(fromOutlook) && fromOutlook.length) {
        return buildRoleActionMix({ action_mix: fromOutlook });
      }
      return [];
    }, [position?.outlook]);

    const onPersonDetail = person => {
      if (!person?.id) {
        return;
      }
      navigate(`${String(baseUrl).replace(/\/$/, '')}/strategy/employee/${person.id}`);
    };

    if (!employeeListApi || !positionId) {
      return (
        <div className={detailStyle['tab-empty']}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={formatMessage({ id: 'position.tabAnalyzeTalentPlaceholder' })} />
        </div>
      );
    }

    if (loading) {
      return <Spin />;
    }

    return <RoleTalentActions people={people} actionMix={actionMix} baseUrl={baseUrl} onPersonDetail={onPersonDetail} />;
  })
);

export default AnalyzeTalent;
