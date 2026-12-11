import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIntl } from '@kne/react-intl';
import { createWithRemoteLoader } from '@kne/remote-loader';
import classnames from 'classnames';
import withLocale from './withLocale';
import style from './style.module.scss';

const PriorityActions = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, apis, baseUrl = '' }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const [actions, setActions] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!apis?.priorityActions) {
          setActions([]);
          setLoading(false);
          return;
        }
        setLoading(true);
        try {
          const { data: res } = await ajax(
            Object.assign({}, apis.priorityActions, {
              params: { limit: 6, assessmentStatus: 'completed' }
            })
          );
          if (cancelled) {
            return;
          }
          const pageData = res?.code === 0 ? res.data?.pageData || [] : [];
          setActions(Array.isArray(pageData) ? pageData : []);
        } catch (e) {
          if (!cancelled) {
            setActions([]);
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
    }, [ajax, apis?.priorityActions]);

    const openAction = action => {
      if (action.reason === 'move') {
        navigate(`${baseUrl}/management/market`);
        return;
      }
      if (action.reason === 'hire') {
        navigate(`${baseUrl}/strategy/employee`);
        return;
      }
      if (action.roleId) {
        navigate(`${baseUrl}/strategy/position/${action.roleId}`);
      }
    };

    return (
      <section className={classnames(style.panel, style.glass)}>
        <h2 className={style['panel-title']}>{formatMessage({ id: 'workforceOverview.actions.title' })}</h2>
        <p className={style['panel-sub']}>{formatMessage({ id: 'workforceOverview.actions.subtitle' })}</p>
        {loading ? (
          <div className={style.empty}>{formatMessage({ id: 'workforceOverview.actions.loading' })}</div>
        ) : actions.length === 0 ? (
          <div className={style.empty}>{formatMessage({ id: 'workforceOverview.actions.empty' })}</div>
        ) : (
          <div className={style.actions}>
            {actions.map(action => (
              <article
                key={action.id}
                className={style['action-card']}
                onClick={() => openAction(action)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openAction(action);
                  }
                }}
                role="button"
                tabIndex={0}
              >
                <div className={style['action-top']}>
                  <span className={style['action-reason']}>{formatMessage({ id: `workforceOverview.actions.${action.reason}` })}</span>
                  <span className={style['action-dept']}>{action.department}</span>
                </div>
                <h3 className={style['action-role']}>{action.roleTitle}</h3>
                <p className={style['action-detail']}>{action.detail || action.title || formatMessage({ id: `workforceOverview.actions.${action.reason}Detail` })}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    );
  })
);

export default PriorityActions;
