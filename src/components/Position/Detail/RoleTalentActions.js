import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CARD_THEME } from '@kne/system-layout';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import {
  assignTalentActionBucket,
  buildTalentActionMixBuckets,
  displayPersonName,
  personInitials,
  TALENT_ACTION_MIX_KEYS
} from './talentActionMix';
import style from './RoleTalentActions.module.scss';

/** Action Mix 策略卡顺序 */
const MIX_FILTER_KEYS = ['upskill', 'reskill', 'move'];
/** 结果与行动筛选：与 draft TALENT_ACTION_FILTERS 一致 */
const RESULT_FILTER_KEYS = ['reskill', 'upskill', 'move'];

/** 报告 common_traits：首句作标题，其余作正文；单句不重复展示 */
const splitTraits = text => {
  const value = String(text || '').trim();
  if (!value) {
    return { title: '', detail: '' };
  }
  const match = value.match(/^([\s\S]{4,120}?[。.!？?\n])([\s\S]*)$/);
  if (match) {
    const title = match[1].replace(/\s+$/g, '').trim();
    const detail = match[2].trim();
    return { title, detail: detail && detail !== title ? detail : '' };
  }
  return { title: value.slice(0, 80), detail: '' };
};

const traitsOf = item => {
  if (!item || typeof item !== 'object') {
    return '';
  }
  const raw = item.commonTraits ?? item.common_traits;
  if (typeof raw === 'string') {
    return raw.trim();
  }
  if (Array.isArray(raw)) {
    return raw
      .map(part => (typeof part === 'string' ? part.trim() : ''))
      .filter(Boolean)
      .join('。');
  }
  return '';
};

const primaryCountOf = item => {
  const n = Number(item?.primaryCount ?? item?.primary_count);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
};

const normalizeChip = type => {
  const key = String(type || '').toLowerCase();
  if (TALENT_ACTION_MIX_KEYS.includes(key)) {
    return key;
  }
  if (key === 'stretch') {
    return 'move';
  }
  if (key === 'develop') {
    return 'develop';
  }
  return 'upskill';
};

/** draft：英文取首字母，中文取首字 */
const avatarGlyph = name => {
  const text = String(name || '').trim();
  if (!text || text === '—') {
    return '?';
  }
  const ch = text[0];
  return /[A-Za-z]/.test(ch) ? ch.toUpperCase() : ch;
};

const SEG_LEVELS = [1, 2, 3, 4];

/** 与员工页 TalentSkillAnalysis HaloMaxGaps 同口径 */
const toSegLevel = value => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return Math.min(4, Math.max(0, Math.round(n)));
};

const gapBandOf = (current, required) => {
  const cur = Number(current) || 0;
  const req = Number(required) || 0;
  if (cur <= 0) {
    return 'not_yet';
  }
  if (req - cur >= 2) {
    return 'emerging';
  }
  if (req > cur) {
    return 'developing';
  }
  return 'ready';
};

/**
 * 岗位报告 Talent Actions：对照 draft rolehub talent tab 还原
 * Action Mix + 结果与行动（名单 / 推荐摘要 / 行动计划三列）
 */
const RoleTalentActions = withLocale(({ people = [], actionMix = null, baseUrl = '', onPersonDetail, detailDisabled = false }) => {
  const { formatMessage } = useIntl();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(null);

  const list = useMemo(
    () =>
      (Array.isArray(people) ? people : [])
        .filter(item => item && (item.id || item.name))
        .map(item => ({
          ...item,
          name: displayPersonName(item)
        })),
    [people]
  );

  const mixByType = useMemo(() => {
    const map = {};
    (Array.isArray(actionMix) ? actionMix : []).forEach(item => {
      if (item?.type) {
        map[String(item.type).toLowerCase()] = item;
      }
    });
    return map;
  }, [actionMix]);

  const buckets = useMemo(() => {
    const fromPeople = buildTalentActionMixBuckets(list);
    if (list.length) {
      return fromPeople;
    }
    return fromPeople.map(bucket => {
      if (bucket.key === 'assess_further') {
        return bucket;
      }
      const fromMix = mixByType[bucket.key];
      return fromMix ? { ...bucket, count: primaryCountOf(fromMix) } : bucket;
    });
  }, [list, mixByType]);
  const total = buckets.reduce((sum, item) => sum + item.count, 0);

  const strategyCards = useMemo(
    () =>
      MIX_FILTER_KEYS.map(type => {
        const fromMix = mixByType[type];
        const bucket = buckets.find(item => item.key === type);
        const count = fromMix ? primaryCountOf(fromMix) || bucket?.count || 0 : bucket?.count || 0;
        const traits = traitsOf(fromMix);
        const empty = !count && !traits;
        const { title: traitsTitle, detail: traitsDetail } = splitTraits(traits);
        // action 行已是类型名；标题勿再回退到同一文案（与报告 common_traits / Desc 对齐）
        return {
          key: type,
          count,
          empty,
          title: empty
            ? formatMessage({ id: 'position.actionMix.strategyEmptyTitle' })
            : traitsTitle || formatMessage({ id: `position.actionMix.${type}Desc` }),
          detail: empty ? formatMessage({ id: 'position.actionMix.strategyEmptyDetail' }) : traitsDetail,
          cta: formatMessage({ id: `position.actionMix.cta.${type}` })
        };
      }),
    [buckets, mixByType, formatMessage]
  );

  const filterCounts = useMemo(() => {
    const counts = { upskill: 0, reskill: 0, move: 0 };
    buckets.forEach(bucket => {
      if (counts[bucket.key] != null) {
        counts[bucket.key] = bucket.count;
      }
    });
    return counts;
  }, [buckets]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter(person => {
      const bucket = assignTalentActionBucket(person);
      if (filter !== 'all' && bucket !== filter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return String(person.name || '')
        .toLowerCase()
        .includes(q);
    });
  }, [list, filter, query]);

  const selected = rows.find(item => item.id === selectedId) || rows[0] || null;
  const selectedBucket = selected ? assignTalentActionBucket(selected) : null;
  // 与员工页能力现状卡一致：优先 priorityGaps（含 current/required），否则 keySkillGaps
  const selectedGaps = (
    Array.isArray(selected?.priorityGaps) && selected.priorityGaps.length
      ? selected.priorityGaps
      : Array.isArray(selected?.keySkillGaps)
        ? selected.keySkillGaps
        : []
  ).slice(0, 3);

  const toggleFilter = next => {
    setFilter(prev => (prev === next ? 'all' : next));
    setSelectedId(null);
  };

  const openPersonDetail = person => {
    if (!person) {
      return;
    }
    if (typeof onPersonDetail === 'function') {
      onPersonDetail(person);
      return;
    }
    const empId = String(person.employeeId || person.id || '').trim();
    // 映射兜底用的数组下标不当作员工 id
    if (!empId || /^\d{1,3}$/.test(empId)) {
      return;
    }
    const root = String(baseUrl || '').replace(/\/$/, '');
    navigate(`${root}/strategy/employee/${empId}`);
  };

  if (!list.length && !(Array.isArray(actionMix) && actionMix.length)) {
    return null;
  }

  return (
    <div className={style.root}>
      <Card theme={CARD_THEME.section} hover={false} title={formatMessage({ id: 'position.talentActions.actionMixTitle' })}>
        <div className={style['mix-bar']} role="img" aria-label={formatMessage({ id: 'position.talentActions.actionMixTitle' })}>
          {buckets.map(bucket => {
            const widthPct = total > 0 ? (bucket.count / total) * 100 : 25;
            return <span key={bucket.key} className={`${style['mix-seg']} ${style[`is-${bucket.key}`]}`} style={{ width: `${Math.max(widthPct, bucket.count ? 8 : 0)}%` }} />;
          })}
        </div>
        <div className={style['mix-tiles']}>
          {buckets.map(bucket => {
            const shown = bucket.people.slice(0, 3);
            const hasMore = bucket.people.length > 3;
            const isFilterable = MIX_FILTER_KEYS.includes(bucket.key);
            const isActive = isFilterable && filter === bucket.key;
            return (
              <button
                key={bucket.key}
                type="button"
                className={`${style['mix-tile']} ${style[`is-${bucket.key}`]}${isActive ? ` ${style['is-active']}` : ''}${isFilterable ? ` ${style['is-filterable']}` : ''}`}
                onClick={isFilterable ? () => toggleFilter(bucket.key) : undefined}
                aria-pressed={isFilterable ? isActive : undefined}
              >
                {shown.length ? (
                  <div className={style['mix-avatars']} aria-hidden="true">
                    {hasMore ? <span className={`${style['mix-avatar']} ${style['is-more']}`}>…</span> : null}
                    {[...shown].reverse().map(person => (
                      <span key={person.id || person.name} className={style['mix-avatar']}>
                        {personInitials(person.name)}
                      </span>
                    ))}
                  </div>
                ) : null}
                <div className={style['mix-count']}>{bucket.count}</div>
                <div className={style['mix-label']}>{formatMessage({ id: `position.actionMix.${bucket.key}` })}</div>
                <p className={style['mix-desc']}>{formatMessage({ id: `position.actionMix.${bucket.key}Desc` })}</p>
              </button>
            );
          })}
        </div>
        <div className={style.strategies}>
          {strategyCards.map(card => {
            const isActive = filter === card.key;
            return (
              <article
                key={card.key}
                className={`${style.strategy}${isActive ? ` ${style['is-active']}` : ''}${card.empty ? ` ${style['is-empty']}` : ''}`}
                role="button"
                tabIndex={0}
                aria-pressed={isActive}
                aria-disabled={card.empty || undefined}
                onClick={() => toggleFilter(card.key)}
                onKeyDown={event => {
                  if (event.key !== 'Enter' && event.key !== ' ') {
                    return;
                  }
                  event.preventDefault();
                  toggleFilter(card.key);
                }}
              >
                <div className={style['strategy-top']}>
                  <div className={style['strategy-action']}>{formatMessage({ id: `position.actionMix.${card.key}` })}</div>
                  <span className={style['strategy-count']}>{formatMessage({ id: 'position.actionMix.peopleCount' }, { count: card.count })}</span>
                </div>
                <div className={style['strategy-title']}>{card.title}</div>
                {card.detail ? <p className={style['strategy-detail']}>{card.detail}</p> : null}
                {card.empty ? null : <span className={style['strategy-cta']}>{card.cta}</span>}
              </article>
            );
          })}
        </div>
      </Card>

      <Card theme={CARD_THEME.section} hover={false} title={formatMessage({ id: 'position.talentActions.resultsTitle' })}>
        <div className={style.split}>
          <div className={style.people}>
            <div className={style.toolbar}>
              <div className={style.filters} role="group" aria-label={formatMessage({ id: 'position.talentActions.actionMixTitle' })}>
                {RESULT_FILTER_KEYS.map(key => (
                  <button
                    key={key}
                    type="button"
                    className={`${style.filter} ${style[`is-${key}`]}${filter === key ? ` ${style['is-active']}` : ''}`}
                    aria-pressed={filter === key}
                    onClick={() => toggleFilter(key)}
                  >
                    {formatMessage({ id: `position.actionMix.${key}` })}
                    <span className={style['filter-count']}>{filterCounts[key]}</span>
                  </button>
                ))}
              </div>
              <input
                className={style.search}
                type="search"
                value={query}
                onChange={event => {
                  setQuery(event.target.value);
                  setSelectedId(null);
                }}
                placeholder={formatMessage({ id: 'position.talentActions.searchPlaceholder' })}
                aria-label={formatMessage({ id: 'position.talentActions.searchPlaceholder' })}
              />
            </div>
            <div className={style['table-wrap']}>
              <table className={style.table}>
                <thead>
                  <tr>
                    <th>{formatMessage({ id: 'position.talentActions.colPerson' })}</th>
                    <th title={formatMessage({ id: 'position.talentActions.colAlignment' })}>{formatMessage({ id: 'position.talentActions.colAlignmentShort' })}</th>
                    <th title={formatMessage({ id: 'position.talentActions.colProfile' })}>{formatMessage({ id: 'position.talentActions.colProfileShort' })}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length ? (
                    rows.map(person => {
                      const bucket = assignTalentActionBucket(person);
                      const isSelected = selected?.id === person.id;
                      return (
                        <tr
                          key={person.id}
                          className={isSelected ? style['is-selected'] : undefined}
                          tabIndex={0}
                          aria-selected={isSelected}
                          onClick={() => setSelectedId(person.id)}
                          onKeyDown={event => {
                            if (event.key !== 'Enter' && event.key !== ' ') {
                              return;
                            }
                            event.preventDefault();
                            setSelectedId(person.id);
                          }}
                        >
                          <td>
                            <div className={style.person}>
                              <span className={style.avatar}>{avatarGlyph(person.name)}</span>
                              <span className={style['person-meta']}>
                                <span className={style['person-name']}>{person.name || '—'}</span>
                                <span className={`${style.chip} ${style[`is-${bucket}`]}`}>{formatMessage({ id: `position.actionMix.${bucket}` })}</span>
                              </span>
                            </div>
                          </td>
                          <td className={style.metric}>{person.readiness == null ? '—' : `${person.readiness}%`}</td>
                          <td className={style.metric}>{person.profileCompletion == null ? '—' : `${Math.round(Number(person.profileCompletion))}%`}</td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr className={style['is-empty']}>
                      <td colSpan={3}>
                        <div className={style['list-empty']}>
                          {formatMessage({
                            id: list.length && (filter !== 'all' || query.trim()) ? 'position.talentActions.emptyFilter' : 'position.talentActions.emptyPerson'
                          })}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <aside className={style.profile}>
            {!selected ? (
              <div className={style['detail-empty']}>{formatMessage({ id: 'position.talentActions.emptyPerson' })}</div>
            ) : (
              <div className={style.card}>
                <div className={style['profile-head']}>
                  <div className={style['profile-identity']}>
                    <span className={style['profile-avatar']} aria-hidden="true">
                      {avatarGlyph(selected.name)}
                    </span>
                    <div className={style['profile-name']}>{selected.name || '—'}</div>
                  </div>
                  <button
                    type="button"
                    className={style.more}
                    disabled={detailDisabled}
                    aria-disabled={detailDisabled || undefined}
                    aria-label={`${selected.name || ''} · ${formatMessage({ id: 'action.detail' })}`}
                    onClick={detailDisabled ? undefined : () => openPersonDetail(selected)}
                  >
                    {formatMessage({ id: 'action.detail' })}
                    <span className={style['more-icon']} aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                        <path d="M5 12h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        <path d="M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </button>
                </div>
                <div className={style['card-stack']}>
                  <div className={`${style.block} ${style.rec} ${style[`is-${selectedBucket}`]}`}>
                    <span className={style['rec-kicker']}>{formatMessage({ id: 'position.talentActions.recommended' })}</span>
                    <strong className={style['rec-title']}>{formatMessage({ id: `position.actionMix.${selectedBucket}` })}</strong>
                    {selectedBucket !== 'assess_further' ? <span className={style['rec-desc']}>{formatMessage({ id: `position.actionMix.${selectedBucket}Desc` })}</span> : null}
                  </div>
                  <div className={`${style.block} ${style['summary-block']}`}>
                    <h4 className={style['block-title']}>{formatMessage({ id: 'position.talentActions.summaryTitle' })}</h4>
                    <p className={`${style['summary-body']}${selected.summary ? '' : ` ${style['is-empty']}`}`}>
                      {selected.summary || formatMessage({ id: 'position.talentActions.emptySummary' })}
                    </p>
                  </div>
                  {selectedGaps.length ? (
                    <div className={style.gaps}>
                      <h3 className={style['gaps-title']}>{formatMessage({ id: 'position.talentSkillMaxGaps' })}</h3>
                      <ul className={style['gaps-list']}>
                        {selectedGaps.map((gap, index) => {
                          const title = gap.name || gap.title || '';
                          const current = toSegLevel(gap.current);
                          const target = Math.max(current, toSegLevel(gap.required) || 4);
                          const band = gapBandOf(gap.current, gap.required);
                          return (
                            <li key={`${gap.rank}-${title}-${index}`} className={`${style['gap-item']} ${style[`band-${band}`] || ''}`}>
                              <div className={style['gap-top']}>
                                <span className={style['gap-name']} title={title}>
                                  {title}
                                </span>
                                <span className={style['gap-band']}>{formatMessage({ id: `position.talentSkillGapBand.${band}` })}</span>
                              </div>
                              <div className={style['gap-segs']} aria-label={`${current} / ${target}`}>
                                {SEG_LEVELS.map(level => {
                                  const on = level <= current;
                                  const isTarget = level === target;
                                  return <span key={level} className={`${style['gap-seg']} ${on ? style['is-on'] : ''} ${isTarget ? style['is-target'] : ''}`} />;
                                })}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </aside>

          <aside className={style.plan}>
            {!selected ? null : (
              <>
                <div className={style['plan-head']}>
                  <h3 className={style['plan-title']}>{formatMessage({ id: 'position.talentActions.planTitle' })}</h3>
                </div>
                {selected.recommendedActions?.length ? (
                  <ol className={style['plan-list']}>
                    {selected.recommendedActions.map((step, index) => {
                      const stepType = normalizeChip(step.type);
                      return (
                        <li key={`${step.type}-${step.rank || index}`} className={`${style['plan-step']} ${style[`is-${stepType}`]}`}>
                          <span className={style['plan-index']} aria-hidden="true">
                            {index + 1}
                          </span>
                          <div className={style['plan-step-body']}>
                            <div className={style['plan-step-type']}>{String(step.type || stepType).toUpperCase()}</div>
                            <div className={style['plan-step-title']}>{step.title || '—'}</div>
                            {step.summary ? <p className={style['plan-step-text']}>{step.summary}</p> : null}
                            {step.cta ? <span className={style['plan-step-cta']}>{step.cta}</span> : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p className={style['detail-empty']}>{formatMessage({ id: 'position.talentActions.emptyPlan' })}</p>
                )}
              </>
            )}
          </aside>
        </div>
      </Card>
    </div>
  );
});

export default RoleTalentActions;
