import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIntl } from '@kne/react-intl';
import classnames from 'classnames';
import withLocale from './withLocale';
import { buildPriorityActions } from './impactModel';
import style from './style.module.scss';

const PriorityActions = ({ roles, baseUrl = '' }) => {
  const { formatMessage } = useIntl();
  const navigate = useNavigate();
  const actions = useMemo(() => buildPriorityActions(roles, 6), [roles]);

  const openAction = action => {
    if (action.reason === 'move') {
      navigate(`${baseUrl}/management/market`);
      return;
    }
    if (action.reason === 'hire') {
      navigate(`${baseUrl}/strategy/employee`);
      return;
    }
    navigate(`${baseUrl}/strategy/position/${action.roleId}`);
  };

  return (
    <section className={classnames(style.panel, style.glass)}>
      <h2 className={style['panel-title']}>{formatMessage({ id: 'workforceOverview.actions.title' })}</h2>
      <p className={style['panel-sub']}>{formatMessage({ id: 'workforceOverview.actions.subtitle' })}</p>
      {actions.length === 0 ? (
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
              <p className={style['action-detail']}>{formatMessage({ id: `workforceOverview.actions.${action.reason}Detail` })}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default withLocale(PriorityActions);
