import { useIntl } from '@kne/react-intl';
import withLocale from '../../withLocale';
import style from './style.module.scss';

/** 技能水平口径 0–5（服务端 priorityGaps.current/required 范围） */
const GAP_LEVELS = [1, 2, 3, 4, 5];

const toLevel = value => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(5, Math.max(0, Math.round(n))) : null;
};

/** 缺少要求水平时不判定档位；keySkillGaps 没有水平数据，只展示名称与说明 */
const gapViewOf = gap => {
  const current = toLevel(gap.current);
  const required = toLevel(gap.required);
  let band = null;
  if (required !== null) {
    const cur = current || 0;
    if (cur <= 0) {
      band = 'not_yet';
    } else if (required - cur >= 2) {
      band = 'emerging';
    } else if (required > cur) {
      band = 'developing';
    } else {
      band = 'ready';
    }
  }
  return {
    title: gap.title || gap.name || '',
    description: typeof gap.description === 'string' ? gap.description.trim() : '',
    current,
    required,
    band,
    hasLevels: current !== null || required !== null
  };
};

/**
 * 最大技能缺口：岗位「结果与行动」与员工能力现状卡共用
 * priorityGaps 有 current/required 时画 0–5 分段条；keySkillGaps 无水平数据只显示名称与说明
 */
const SkillGapList = withLocale(({ gaps, className }) => {
  const { formatMessage } = useIntl();
  const list = (Array.isArray(gaps) ? gaps : []).filter(item => item && (item.title || item.name)).slice(0, 3);
  if (!list.length) {
    return null;
  }
  return (
    <div className={className}>
      <h3 className={style.title}>{formatMessage({ id: 'position.talentSkillMaxGaps' })}</h3>
      <ul className={style.list}>
        {list.map((gap, index) => {
          const view = gapViewOf(gap);
          const cur = view.current || 0;
          const req = view.required || 0;
          const score = formatMessage({ id: 'position.talentSkillGapScore' }, { current: view.current ?? '—', required: view.required ?? '—' });
          return (
            <li key={`${gap.rank}-${view.title}-${index}`} className={`${style.item} ${view.band ? style[`band-${view.band}`] : ''}`}>
              <div className={style.top}>
                <span className={style.name} title={view.title}>
                  {view.title}
                </span>
                {view.band ? <span className={style.band}>{formatMessage({ id: `position.talentSkillGapBand.${view.band}` })}</span> : null}
              </div>
              {view.hasLevels ? (
                <div className={style.meter}>
                  <div className={style.segs} role="img" aria-label={score}>
                    {GAP_LEVELS.map(level => (
                      <span key={level} className={`${style.seg}${level <= cur ? ` ${style['is-on']}` : level <= req ? ` ${style['is-gap']}` : ''}`} />
                    ))}
                  </div>
                  <span className={style.score}>{score}</span>
                </div>
              ) : null}
              {view.description ? <p className={style.desc}>{view.description}</p> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
});

export default SkillGapList;
