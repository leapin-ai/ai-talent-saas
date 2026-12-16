import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CARD_THEME } from '@kne/system-layout';
import { useIntl } from '@kne/react-intl';
import withLocale from '../withLocale';
import { assignTalentActionBucket, buildTalentActionMixBuckets, displayPersonName, personInitials, TALENT_ACTION_MIX_KEYS } from './talentActionMix';
import SkillGapList from './SkillGapList';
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

/** 名单虚拟滚动：行高固定，只渲染视口附近的行 */
const ROW_HEIGHT = 64;
const ROW_GAP = 2;
const ROW_STRIDE = ROW_HEIGHT + ROW_GAP;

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
          title: empty ? formatMessage({ id: 'position.actionMix.strategyEmptyTitle' }) : traitsTitle || formatMessage({ id: `position.actionMix.${type}Desc` }),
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

  const listBodyRef = useRef(null);
  const [listViewport, setListViewport] = useState({ height: 0, scrollTop: 0 });
  useEffect(() => {
    const el = listBodyRef.current;
    if (!el) {
      return undefined;
    }
    const sync = () => setListViewport({ height: el.clientHeight, scrollTop: el.scrollTop });
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    el.addEventListener('scroll', sync, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', sync);
    };
  }, [rows.length]);
  const virtualStart = Math.max(0, Math.floor(listViewport.scrollTop / ROW_STRIDE) - 3);
  const virtualCount = Math.ceil((listViewport.height || ROW_STRIDE) / ROW_STRIDE) + 6;
  const virtualRows = rows.slice(virtualStart, Math.min(rows.length, virtualStart + virtualCount));

  const selected = rows.find(item => item.id === selectedId) || rows[0] || null;
  const selectedBucket = selected ? assignTalentActionBucket(selected) : null;
  // 与员工页能力现状卡一致：优先 priorityGaps（含 current/required），否则 keySkillGaps
  const selectedGaps = (Array.isArray(selected?.priorityGaps) && selected.priorityGaps.length ? selected.priorityGaps : Array.isArray(selected?.keySkillGaps) ? selected.keySkillGaps : []).slice(0, 3);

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
        <div className={style['mix-cards']}>
          {buckets.map(bucket => {
            const card = strategyCards.find(item => item.key === bucket.key);
            const isFilterable = !!card;
            const isActive = isFilterable && filter === bucket.key;
            const shown = bucket.people.slice(0, 3);
            const moreCount = bucket.people.length - shown.length;
            const interactive = isFilterable
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-pressed': isActive,
                  onClick: () => toggleFilter(bucket.key),
                  onKeyDown: event => {
                    if (event.key !== 'Enter' && event.key !== ' ') {
                      return;
                    }
                    event.preventDefault();
                    toggleFilter(bucket.key);
                  }
                }
              : {};
            return (
              <div key={bucket.key} className={`${style['mix-card']} ${style[`is-${bucket.key}`]}${isFilterable ? ` ${style['is-filterable']}` : ''}${isActive ? ` ${style['is-active']}` : ''}`} {...interactive}>
                <div className={style['mix-head']}>
                  <span className={style['mix-count']}>{bucket.count}</span>
                  {shown.length ? (
                    <span className={style['mix-avatars']} aria-hidden="true">
                      {shown.map(person => (
                        <span key={person.id || person.name} className={style['mix-avatar']}>
                          {personInitials(person.name)}
                        </span>
                      ))}
                      {moreCount > 0 ? <span className={`${style['mix-avatar']} ${style['is-more']}`}>+{moreCount}</span> : null}
                    </span>
                  ) : null}
                </div>
                <div className={style['mix-label']}>{formatMessage({ id: `position.actionMix.${bucket.key}` })}</div>
                <p className={style['mix-desc']}>{formatMessage({ id: `position.actionMix.${bucket.key}Desc` })}</p>
                {card ? (
                  <div className={`${style['mix-strategy']}${card.empty ? ` ${style['is-empty']}` : ''}`}>
                    <div className={style['mix-strategy-title']}>{card.title}</div>
                    {card.detail ? <p className={style['mix-strategy-detail']}>{card.detail}</p> : null}
                    {card.empty ? null : <span className={style['mix-cta']}>{card.cta}</span>}
                  </div>
                ) : null}
              </div>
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
                  <button key={key} type="button" className={`${style.filter} ${style[`is-${key}`]}${filter === key ? ` ${style['is-active']}` : ''}`} aria-pressed={filter === key} onClick={() => toggleFilter(key)}>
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
            <div className={style.list}>
              <div className={style['list-head']}>
                <span>{formatMessage({ id: 'position.talentActions.colPerson' })}</span>
                <span title={formatMessage({ id: 'position.talentActions.colAlignment' })}>{formatMessage({ id: 'position.talentActions.colAlignmentShort' })}</span>
                <span title={formatMessage({ id: 'position.talentActions.colProfile' })}>{formatMessage({ id: 'position.talentActions.colProfileShort' })}</span>
              </div>
              <div className={style['list-body']} ref={listBodyRef}>
                {rows.length ? (
                  <div className={style['list-virtual']} style={{ height: rows.length * ROW_STRIDE }}>
                    <div className={style['list-window']} style={{ top: virtualStart * ROW_STRIDE }}>
                      {virtualRows.map(person => {
                        const bucket = assignTalentActionBucket(person);
                        const isSelected = selected?.id === person.id;
                        return (
                          <div
                            key={person.id}
                            className={`${style['list-row']}${isSelected ? ` ${style['is-selected']}` : ''}`}
                            role="button"
                            tabIndex={0}
                            aria-pressed={isSelected}
                            onClick={() => setSelectedId(person.id)}
                            onKeyDown={event => {
                              if (event.key !== 'Enter' && event.key !== ' ') {
                                return;
                              }
                              event.preventDefault();
                              setSelectedId(person.id);
                            }}
                          >
                            <span className={style.person}>
                              <span className={style.avatar}>{avatarGlyph(person.name)}</span>
                              <span className={style['person-meta']}>
                                <span className={style['person-name']}>{person.name || '—'}</span>
                                <span className={`${style.chip} ${style[`is-${bucket}`]}`}>{formatMessage({ id: `position.actionMix.${bucket}` })}</span>
                              </span>
                            </span>
                            <span className={style.metric}>{person.readiness == null ? '—' : `${person.readiness}%`}</span>
                            <span className={style.metric}>{person.profileCompletion == null ? '—' : `${Math.round(Number(person.profileCompletion))}%`}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className={style['list-empty']}>
                    {formatMessage({
                      id: list.length && (filter !== 'all' || query.trim()) ? 'position.talentActions.emptyFilter' : 'position.talentActions.emptyPerson'
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className={style.detail}>
            {!selected ? (
              <div className={style['detail-empty']}>{formatMessage({ id: 'position.talentActions.emptyPerson' })}</div>
            ) : (
              <>
                <div className={style['detail-head']}>
                  <span className={style['detail-avatar']} aria-hidden="true">
                    {avatarGlyph(selected.name)}
                  </span>
                  <div className={style['detail-id']}>
                    <div className={style['detail-name']}>{selected.name || '—'}</div>
                    <div className={style.rec}>
                      <span>{formatMessage({ id: 'position.talentActions.recommended' })}</span>
                      <span className={`${style.chip} ${style[`is-${selectedBucket}`]}`}>{formatMessage({ id: `position.actionMix.${selectedBucket}` })}</span>
                      {selectedBucket !== 'assess_further' ? <span>{formatMessage({ id: `position.actionMix.${selectedBucket}Desc` })}</span> : null}
                    </div>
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
                <div className={style['detail-body']}>
                  <div className={style.profile}>
                    <div>
                      <h3 className={style['block-title']}>{formatMessage({ id: 'position.talentActions.summaryTitle' })}</h3>
                      <p className={`${style['summary-body']}${selected.summary ? '' : ` ${style['is-empty']}`}`}>{selected.summary || formatMessage({ id: 'position.talentActions.emptySummary' })}</p>
                    </div>
                    <SkillGapList gaps={selectedGaps} />
                  </div>
                  <div className={style.plan}>
                    <h3 className={style['block-title']}>{formatMessage({ id: 'position.talentActions.planTitle' })}</h3>
                    {selected.recommendedActions?.length ? (
                      <ol className={style['plan-list']}>
                        {selected.recommendedActions.map((step, index) => {
                          const stepType = normalizeChip(step.type);
                          return (
                            <li key={`${step.type}-${step.rank || index}`} className={style['plan-step']}>
                              <span className={style['plan-index']} aria-hidden="true">
                                {index + 1}
                              </span>
                              <div className={style['plan-step-body']}>
                                <div className={`${style['plan-step-type']} ${style[`is-${stepType}`] || ''}`}>
                                  {TALENT_ACTION_MIX_KEYS.includes(stepType) ? formatMessage({ id: `position.actionMix.${stepType}` }) : step.type || stepType}
                                </div>
                                <div className={style['plan-step-title']}>{step.title || '—'}</div>
                                {step.summary ? <p className={style['plan-step-text']}>{step.summary}</p> : null}
                                {step.cta ? <span className={style['plan-step-cta']}>{step.cta}</span> : null}
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    ) : (
                      <p className={style['summary-body']}>{formatMessage({ id: 'position.talentActions.emptyPlan' })}</p>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
});

export default RoleTalentActions;
