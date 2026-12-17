import { useIntl } from '@kne/react-intl';
import withLocale from '../../withLocale';
import style from './style.module.scss';

/** 四档，从低到高。服务端 current/required 仍是 0–5，落档时折叠，不按差值判档 */
const BANDS = ['not_yet', 'emerging', 'developing', 'ready'];

const toLevel = value => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(5, Math.max(0, Math.round(n))) : null;
};

/** 0 尚未具备；1 起步中；2–3 发展中；4–5 已就绪 */
const bandIndexOf = level => {
  const n = level || 0;
  if (n <= 0) {
    return 0;
  }
  if (n <= 1) {
    return 1;
  }
  if (n <= 3) {
    return 2;
  }
  return 3;
};

/** 缺少要求水平时不判定档位；keySkillGaps 没有水平数据，只展示名称与说明 */
const gapViewOf = gap => {
  const current = toLevel(gap.current);
  const required = toLevel(gap.required);
  const currentBand = current === null && required === null ? null : bandIndexOf(current);
  const requiredBand = required === null ? null : bandIndexOf(required);
  return {
    title: gap.title || gap.name || '',
    description: typeof gap.description === 'string' ? gap.description.trim() : '',
    currentBand,
    requiredBand,
    band: currentBand === null ? null : BANDS[currentBand],
    hasLevels: current !== null || required !== null
  };
};

/**
 * 最大技能缺口：岗位「结果与行动」与员工能力现状卡共用
 * priorityGaps 有 current/required 时画四档条：实心到当前档，浅色只画跨到更高要求档的部分。
 * 同一档内不再画成「n → n」。keySkillGaps 无水平数据只显示名称与说明。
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
      <p className={style.sub}>{formatMessage({ id: 'position.talentSkillMaxGapsSubtitle' })}</p>
      <ul className={style.list}>
        {list.map((gap, index) => {
          const view = gapViewOf(gap);
          const bandLabel = view.band ? formatMessage({ id: `position.talentSkillGapBand.${view.band}` }) : '';
          return (
            <li key={`${gap.rank}-${view.title}-${index}`} className={`${style.item} ${view.band ? style[`band-${view.band}`] : ''}`}>
              <div className={style.top}>
                <span className={style.name} title={view.title}>
                  {view.title}
                </span>
                {view.band ? <span className={style.band}>{bandLabel}</span> : null}
              </div>
              {view.hasLevels ? (
                <div className={style.meter}>
                  <div className={style.segs} role="img" aria-label={bandLabel}>
                    {BANDS.map((band, bandIndex) => {
                      const filled = view.currentBand !== null && bandIndex <= view.currentBand;
                      const gapTo = !filled && view.requiredBand !== null && view.requiredBand > view.currentBand && bandIndex <= view.requiredBand;
                      return <span key={band} className={`${style.seg}${filled ? ` ${style['is-on']}` : gapTo ? ` ${style['is-gap']}` : ''}`} />;
                    })}
                  </div>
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
