import { useMemo, useState } from 'react';
import { Empty } from 'antd';
import { Card } from '@kne/react-box';
import { useIntl } from '@kne/react-intl';
import { Link, useLocation } from 'react-router-dom';
import classnames from 'classnames';
import { MdAdd, MdCallMerge, MdTrendingUp } from 'react-icons/md';
import style from './style.module.scss';
import keyStyle from './keySkillChanges.module.scss';
import iconPath from './assets/icon-path.svg';

const getChangeType = item => {
  const count = (item.skillNow || []).length;
  if (count === 0) {
    return 'new';
  }
  return count > 1 ? 'merge' : 'upgrade';
};

const CHANGE_ICONS = {
  merge: MdCallMerge,
  upgrade: MdTrendingUp,
  new: MdAdd
};

const CATEGORY_KEYS = ['tool', 'action', 'knowledge'];

const ACTION_TEMPLATES = [
  {
    reskill: { nameId: 'talentProfile.rec.reskill.playbook.name', bodyId: 'talentProfile.rec.reskill.playbook' },
    coach: { nameId: 'talentProfile.rec.coach.shadow.name', bodyId: 'talentProfile.rec.coach.shadow' },
    move: { nameId: 'talentProfile.rec.move.adjacent.name', bodyId: 'talentProfile.rec.move.adjacent' }
  },
  {
    reskill: { nameId: 'talentProfile.rec.reskill.course.name', bodyId: 'talentProfile.rec.reskill.course' },
    coach: { nameId: 'talentProfile.rec.coach.1on1.name', bodyId: 'talentProfile.rec.coach.1on1' },
    move: { nameId: 'talentProfile.rec.move.project.name', bodyId: 'talentProfile.rec.move.project' }
  },
  {
    reskill: { nameId: 'talentProfile.rec.reskill.lab.name', bodyId: 'talentProfile.rec.reskill.lab' },
    coach: { nameId: 'talentProfile.rec.coach.peer.name', bodyId: 'talentProfile.rec.coach.peer' },
    move: { nameId: 'talentProfile.rec.move.rotation.name', bodyId: 'talentProfile.rec.move.rotation' }
  }
];

const buildActions = (formatMessage, index, marketHref) => {
  const tpl = ACTION_TEMPLATES[index % ACTION_TEMPLATES.length];
  return [
    {
      key: 'reskill',
      type: formatMessage({ id: 'talentProfile.rec.reskill' }),
      name: formatMessage({ id: tpl.reskill.nameId }),
      body: formatMessage({ id: tpl.reskill.bodyId }),
      cta: formatMessage({ id: 'talentProfile.rec.cta.learn' }),
      href: null
    },
    {
      key: 'coach',
      type: formatMessage({ id: 'talentProfile.rec.coach' }),
      name: formatMessage({ id: tpl.coach.nameId }),
      body: formatMessage({ id: tpl.coach.bodyId }),
      cta: formatMessage({ id: 'talentProfile.rec.cta.coach' }),
      href: null
    },
    {
      key: 'move',
      type: formatMessage({ id: 'talentProfile.rec.move' }),
      name: formatMessage({ id: tpl.move.nameId }),
      body: formatMessage({ id: tpl.move.bodyId }),
      cta: formatMessage({ id: 'talentProfile.rec.cta.move' }),
      href: marketHref
    }
  ];
};

const KeySkillChanges = ({ gaps, extra }) => {
  const { formatMessage } = useIntl();
  const { pathname } = useLocation();
  const marketHref = useMemo(() => {
    const match = String(pathname || '').match(/^(\/[^/]+)/);
    return `${match ? match[1] : '/tenant'}/market`;
  }, [pathname]);
  const list = useMemo(() => (Array.isArray(gaps) ? gaps : []).slice().sort((a, b) => (a.rank || 0) - (b.rank || 0)), [gaps]);
  const [activeIndex, setActiveIndex] = useState(0);
  const safeIndex = list.length ? Math.min(Math.max(activeIndex, 0), list.length - 1) : -1;
  const activeActions = safeIndex >= 0 ? buildActions(formatMessage, safeIndex, marketHref) : [];

  if (!list.length && !extra) {
    return null;
  }

  return (
    <Card
      className={style['future-task-card']}
      hover={false}
      padding={0}
      title={
        <span className={style['section-title']}>
          <span className={style['section-icon']}>
            <img src={iconPath} alt="" />
          </span>
          {formatMessage({ id: 'talentProfile.keySkillChanges' })}
        </span>
      }
      extra={extra}
    >
      {!list.length ? (
        <Empty description={formatMessage({ id: 'talentProfile.keySkillEmpty' })} />
      ) : (
        <div className={keyStyle.layout}>
          <div className={keyStyle.main}>
            <div className={keyStyle.table}>
              <div className={classnames(keyStyle.row, keyStyle.head)}>
                <div className={keyStyle.now}>{formatMessage({ id: 'talentProfile.keySkillNow' })}</div>
                <div className={keyStyle.change} />
                <div className={keyStyle.future}>{formatMessage({ id: 'talentProfile.keySkillFuture' })}</div>
              </div>
              {list.map((item, index) => {
                const type = getChangeType(item);
                const ChangeIcon = CHANGE_ICONS[type];
                const tasks = [item.primaryTask].concat(item.alsoOnTasks || []).filter(Boolean);
                const active = index === safeIndex;
                return (
                  <div
                    key={`${item.rank}-${item.name}-${index}`}
                    className={classnames(keyStyle.row, active && keyStyle.active)}
                    onMouseEnter={() => setActiveIndex(index)}
                    onFocus={() => setActiveIndex(index)}
                    tabIndex={0}
                    role="button"
                    aria-pressed={active}
                  >
                    <div className={keyStyle.now}>
                      {type === 'new' ? (
                        <span className={keyStyle.none}>—</span>
                      ) : (
                        item.skillNow.map(skill => (
                          <div key={skill} className={keyStyle['now-item']}>
                            {skill}
                          </div>
                        ))
                      )}
                    </div>
                    <div className={classnames(keyStyle.change, keyStyle[`is-${type}`])}>
                      <span className={keyStyle['change-tag']}>
                        <ChangeIcon className={keyStyle['change-icon']} />
                        {formatMessage({ id: `talentProfile.keySkillType.${type}` })}
                      </span>
                      <span className={keyStyle['change-arrow']} />
                    </div>
                    <div className={keyStyle.future}>
                      <div className={classnames(keyStyle['future-name'], type === 'new' && keyStyle['is-new'])}>{item.skillFuture || item.name}</div>
                      <div className={keyStyle['future-meta']}>
                        {CATEGORY_KEYS.includes(item.category) ? <span className={keyStyle.category}>{formatMessage({ id: `talentProfile.keySkillCategory.${item.category}` })}</span> : null}
                        {tasks.length ? (
                          <span className={keyStyle.tasks} title={tasks.join(' / ')}>
                            {item.primaryTask || tasks[0]}
                            {tasks.length > 1 ? <span className={keyStyle['tasks-more']}>+{tasks.length - 1}</span> : null}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <aside className={keyStyle.rec} aria-live="polite">
            <div className={keyStyle['rec-inner']}>
              <h3 className={keyStyle['rec-title']}>{formatMessage({ id: 'talentProfile.rec.title' })}</h3>
              {activeActions.length ? (
                <div className={keyStyle['rec-list']}>
                  {activeActions.map(action => (
                    <div className={keyStyle['rec-card']} key={action.key}>
                      <div className={keyStyle['rec-card-head']}>
                        <strong>
                          {action.type}
                          <span className={keyStyle['rec-sep']}> · </span>
                          {action.name}
                        </strong>
                      </div>
                      <p>{action.body}</p>
                      {action.href ? (
                        <Link className={keyStyle['rec-cta']} to={action.href}>
                          {action.cta}
                        </Link>
                      ) : (
                        <span className={keyStyle['rec-cta']} role="text">
                          {action.cta}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className={keyStyle['rec-empty']}>{formatMessage({ id: 'talentProfile.rec.empty' })}</p>
              )}
            </div>
          </aside>
        </div>
      )}
    </Card>
  );
};

export default KeySkillChanges;
