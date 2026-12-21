import { Empty } from 'antd';
import { Card, CARD_THEME } from '@kne/system-layout';
import { useIntl } from '@kne/react-intl';
import classnames from 'classnames';
import style from './style.module.scss';

const TYPE_LOCALE = {
  upskill: 'talentProfile.rec.upskill',
  reskill: 'talentProfile.rec.reskill',
  move: 'talentProfile.rec.move',
  coach: 'talentProfile.rec.coach'
};

/**
 * 个人报告右上角「行动计划」——与岗位报告「岗位展望 / 差距建议」同一套 CARD_THEME.section。
 */
const ActionPlanCard = ({ actions, extra = null }) => {
  const { formatMessage } = useIntl();
  const list = (Array.isArray(actions) ? actions : [])
    .slice()
    .sort((a, b) => (a.rank || 0) - (b.rank || 0))
    .slice(0, 3);

  return (
    <Card
      className={style['action-plan-card']}
      theme={CARD_THEME.section}
      hover={false}
      title={formatMessage({ id: 'talentProfile.actionPlanTitle' })}
      description={formatMessage({ id: 'talentProfile.actionPlanSubtitle' })}
      extra={extra}
    >
      <div className={classnames(style['action-plan-body'], !list.length && style['action-plan-body-empty'])}>
        {!list.length ? (
          <Empty description={formatMessage({ id: 'talentProfile.actionPlanEmpty' })} />
        ) : (
          <div className={style['action-plan-list']}>
            {list.map((step, index) => {
              const typeKey = String(step.type || '').toLowerCase();
              const typeLabel = TYPE_LOCALE[typeKey]
                ? formatMessage({ id: TYPE_LOCALE[typeKey] })
                : step.type || formatMessage({ id: 'talentProfile.rec.upskill' });
              const isRecommended = index === 0;
              return (
                <article key={`${step.rank}-${step.title}-${index}`} className={classnames(style['action-plan-item'], isRecommended && style['is-recommended'])}>
                  <div className={style['action-plan-item-action']}>
                    <span>{typeLabel}</span>
                    {isRecommended ? <span className={style['action-plan-item-mark']}>{formatMessage({ id: 'talentProfile.actionPlanRecommended' })}</span> : null}
                  </div>
                  <div className={style['action-plan-item-title']}>{step.title || '—'}</div>
                  {step.summary ? <p className={style['action-plan-item-detail']}>{step.summary}</p> : null}
                  {step.ctaUrl ? (
                    <a className={classnames(style['action-plan-item-cta'], style['is-link'])} href={step.ctaUrl} target="_blank" rel="noopener noreferrer">
                      {step.cta || step.ctaUrl}
                    </a>
                  ) : step.cta ? (
                    <span className={style['action-plan-item-cta']}>{step.cta}</span>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
};

export default ActionPlanCard;
