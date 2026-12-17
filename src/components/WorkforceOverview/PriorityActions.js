import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIntl } from '@kne/react-intl';
import { createWithRemoteLoader } from '@kne/remote-loader';
import classnames from 'classnames';
import HintMark from '../../commons/HintMark';
import withLocale from './withLocale';
import style from './style.module.scss';

const COLUMNS = ['upskill', 'reskill', 'move'];

const cellText = list => (Array.isArray(list) && list.length ? list.join(', ') : '—');

const PriorityActions = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset']
})(
  withLocale(({ remoteModules, apis, baseUrl = '' }) => {
    const [usePreset] = remoteModules;
    const { ajax } = usePreset();
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const [roles, setRoles] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!apis?.priorityActions) {
          setRoles([]);
          setLoading(false);
          return;
        }
        setLoading(true);
        try {
          const { data: res } = await ajax(Object.assign({}, apis.priorityActions, { params: { readinessPublished: '1' } }));
          if (cancelled) {
            return;
          }
          const pageData = res?.code === 0 ? res.data?.pageData || [] : [];
          setRoles(Array.isArray(pageData) ? pageData : []);
        } catch (e) {
          if (!cancelled) {
            setRoles([]);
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

    const openRole = roleId => {
      if (roleId) {
        navigate(`${baseUrl}/strategy/position/${roleId}`);
      }
    };

    return (
      <section className={classnames(style.panel, style.glass)} aria-label={formatMessage({ id: 'workforceOverview.actions.title' })}>
        <div className={style['panel-head']}>
          <h2 className={style['panel-title']}>{formatMessage({ id: 'workforceOverview.actions.title' })}</h2>
          <p className={style['panel-sub']}>{formatMessage({ id: 'workforceOverview.actions.subtitle' })}</p>
        </div>
        {loading ? (
          <div className={style.empty}>{formatMessage({ id: 'workforceOverview.actions.loading' })}</div>
        ) : roles.length === 0 ? (
          <div className={style.empty}>{formatMessage({ id: 'workforceOverview.actions.empty' })}</div>
        ) : (
          <div className={style.portfolio} role="table">
            <div className={classnames(style['portfolio-row'], style['portfolio-head'])} role="row">
              <div role="columnheader">{formatMessage({ id: 'workforceOverview.actions.column.role' })}</div>
              {COLUMNS.map(key => (
                <div key={key} role="columnheader" className={style[`portfolio-${key}`]}>
                  {formatMessage({ id: `workforceOverview.actions.column.${key}` })}
                  <HintMark title={formatMessage({ id: `workforceOverview.actions.column.${key}Tip` })} />
                </div>
              ))}
            </div>
            {roles.map(role => (
              <div key={role.id || role.roleId} className={style['portfolio-row']} role="row">
                <div role="cell">
                  <button type="button" className={style['portfolio-role']} onClick={() => openRole(role.roleId)}>
                    <span className={style['portfolio-role-name']}>{role.roleTitle}</span>
                    <span className={style['portfolio-role-dept']}>{role.department}</span>
                  </button>
                </div>
                {COLUMNS.map(key => (
                  <div key={key} role="cell" className={style['portfolio-cell']}>
                    {cellText(role[key])}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>
    );
  })
);

export default PriorityActions;
