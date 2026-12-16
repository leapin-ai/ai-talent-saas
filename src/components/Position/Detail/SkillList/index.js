import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Empty, Flex } from 'antd';
import Tooltip from '../../../../commons/ResponsiveTooltip';
import { useIntl } from '@kne/react-intl';
import classnames from 'classnames';
import withLocale from '../../withLocale';
import ActivityTaskTable from '@components/ActivityTaskTable';
import { PINNED_SCROLL_MAX_HEIGHT } from '@components/PinnedScrollPanel';
import ImportanceBar from './ImportanceBar';
import ChangeTag from './ChangeTag';
import SkillPreview from './SkillPreview';
import { CHANGE_META, CHANGE_VALUES, countByChange, LEVEL_META, formatActivityGroup, normalizeSkills } from './skillModel';
import style from './style.module.scss';

// 筛选条 / 看板列单独排除；CHANGE_VALUES 保留供表单与 ChangeTag
const BOARD_COLUMN_KEYS = CHANGE_VALUES.filter(key => key !== 'new' && key !== 'must_build');

/** aiExposure → 任务 AI 构成列，与 buildRoleAiMix 同一规则 */
const MIX_COLUMNS = [
  { key: 'automated', exposure: 'high', labelKey: 'position.aiMix.automated', bg: '#eef2ff', color: '#4338ca' },
  { key: 'augmented', exposure: 'medium', labelKey: 'position.aiMix.augmented', bg: '#ecfeff', color: '#0e7490' },
  { key: 'humanLed', exposure: 'low', labelKey: 'position.aiMix.humanLed', bg: '#fff7ed', color: '#c2410c' }
];
const BOARD_COL_GAP = 12;
const BOARD_COL_MIN = 220;
const BOARD_COL_MAX = 300;

/**
 * 一屏能完整放下几列：列宽均分容器（夹在 min/max），点数=页数。
 * 可用宽度预留 1px，避免末列右边框贴齐 overflow 被裁掉。
 */
const fitBoardPages = (width, total) => {
  const count = Math.max(1, total);
  if (!Number.isFinite(width) || width <= 0) {
    return { colsPerView: 1, colWidth: BOARD_COL_MIN, pageCount: count, pageStride: BOARD_COL_MIN + BOARD_COL_GAP };
  }
  const usable = Math.max(BOARD_COL_MIN, Math.floor(width) - 1);
  let colsPerView = 1;
  for (let n = 1; n <= count; n += 1) {
    if ((usable - (n - 1) * BOARD_COL_GAP) / n >= BOARD_COL_MIN) {
      colsPerView = n;
    } else {
      break;
    }
  }
  let colWidth = Math.floor((usable - (colsPerView - 1) * BOARD_COL_GAP) / colsPerView);
  if (colWidth > BOARD_COL_MAX) {
    colsPerView = Math.max(1, Math.min(count, Math.floor((usable + BOARD_COL_GAP) / (BOARD_COL_MAX + BOARD_COL_GAP))));
    colWidth = Math.floor((usable - (colsPerView - 1) * BOARD_COL_GAP) / colsPerView);
    colWidth = Math.min(BOARD_COL_MAX, Math.max(BOARD_COL_MIN, colWidth));
  }
  const pageStride = colsPerView * (colWidth + BOARD_COL_GAP);
  return {
    colsPerView,
    colWidth,
    pageCount: Math.ceil(count / colsPerView),
    pageStride
  };
};

const boardPageOffset = (page, layout, maxLeft) => {
  const { pageCount, pageStride } = layout;
  if (pageCount <= 1 || pageStride <= 0) {
    return 0;
  }
  const cappedMax = Math.max(0, maxLeft);
  return Math.min(page * pageStride, cappedMax);
};

const nearestBoardPage = (scrollLeft, layout, maxLeft) => {
  const { pageCount } = layout;
  if (pageCount <= 1) {
    return 0;
  }
  let best = 0;
  let bestDist = Infinity;
  for (let page = 0; page < pageCount; page += 1) {
    const dist = Math.abs(scrollLeft - boardPageOffset(page, layout, maxLeft));
    if (dist < bestDist) {
      bestDist = dist;
      best = page;
    }
  }
  return best;
};

const sortByImportanceShift = (a, b) => {
  const da = Math.abs((Number(a.importanceYear) || 0) - (Number(a.importanceNow) || 0));
  const db = Math.abs((Number(b.importanceYear) || 0) - (Number(b.importanceNow) || 0));
  if (db !== da) {
    return db - da;
  }
  return String(a.name || '').localeCompare(String(b.name || ''));
};

const SkillList = withLocale(({ skill, filter: controlledFilter, onFilterChange, focusSkillId, taskView = 'list', onTaskViewChange, title }) => {
  const { formatMessage } = useIntl();
  const [innerFilter, setInnerFilter] = useState('all');
  const filter = controlledFilter ?? innerFilter;
  const setFilter = onFilterChange || setInnerFilter;
  const [selectedId, setSelectedId] = useState(null);
  const [expanded, setExpanded] = useState({});
  const [boardPage, setBoardPage] = useState(0);
  const [boardFocusKey, setBoardFocusKey] = useState(BOARD_COLUMN_KEYS[0]);
  const [boardLayout, setBoardLayout] = useState(() => fitBoardPages(0, BOARD_COLUMN_KEYS.length));
  const boardStripRef = useRef(null);
  const boardPageRef = useRef(0);
  const boardLayoutRef = useRef(boardLayout);
  const boardScrollLockRef = useRef(false);
  const boardSnapTimerRef = useRef(null);

  const skills = useMemo(() => normalizeSkills(skill), [skill]);
  const counts = useMemo(() => countByChange(skills), [skills]);
  const isBoard = taskView === 'board';
  const isMix = taskView === 'mix';
  const isStrip = isBoard || isMix;
  const stripColumnCount = isMix ? MIX_COLUMNS.length : BOARD_COLUMN_KEYS.length;

  useEffect(() => {
    boardLayoutRef.current = boardLayout;
  }, [boardLayout]);

  useEffect(() => {
    if (filter !== 'all' && !BOARD_COLUMN_KEYS.includes(filter)) {
      setFilter('all');
    }
  }, [filter, setFilter]);

  const displaySkills = useMemo(() => {
    if (isBoard || filter === 'all') {
      return skills;
    }
    return skills.filter(item => item.change === filter);
  }, [skills, filter, isBoard]);

  const boardColumns = useMemo(() => {
    return BOARD_COLUMN_KEYS.map(key => {
      const meta = CHANGE_META[key];
      return {
        key,
        meta,
        tasks: skills
          .filter(item => item.change === key)
          .slice()
          .sort(sortByImportanceShift)
      };
    });
  }, [skills]);

  const mixColumns = useMemo(() => {
    return MIX_COLUMNS.map(column => ({
      ...column,
      tasks: skills
        .filter(item => item.aiExposure === column.exposure)
        .slice()
        .sort(sortByImportanceShift)
    }));
  }, [skills]);

  const groups = useMemo(() => {
    const map = new Map();
    displaySkills.forEach(item => {
      const key = formatActivityGroup(item.activityCode, item.activityTitle) || item.activityGroup || '';
      if (!map.has(key)) {
        map.set(key, {
          id: key || 'ungrouped',
          code: item.activityCode || '',
          title: item.activityTitle || item.activityGroup || '',
          children: []
        });
      }
      map.get(key).children.push(item);
    });
    return [...map.values()].map(group => ({
      ...group,
      title: group.title || (group.code ? '' : formatMessage({ id: 'position.taskTitle' })),
      countLabel: formatMessage({ id: 'position.activityTaskCount' }, { count: group.children.length })
    }));
  }, [displaySkills, formatMessage]);

  const selectableSkills = useMemo(() => {
    if (isMix) {
      return mixColumns.flatMap(column => column.tasks);
    }
    if (isBoard) {
      return boardColumns.flatMap(column => column.tasks);
    }
    return groups.flatMap(group => group.children);
  }, [isMix, isBoard, mixColumns, boardColumns, groups]);

  const applyBoardLayout = useCallback(next => {
    boardLayoutRef.current = next;
    const strip = boardStripRef.current;
    if (strip) {
      strip.style.setProperty('--board-col-width', `${next.colWidth}px`);
    }
    setBoardLayout(prev => {
      if (
        prev.colsPerView === next.colsPerView &&
        prev.pageCount === next.pageCount &&
        Math.abs(prev.colWidth - next.colWidth) < 0.5 &&
        Math.abs(prev.pageStride - next.pageStride) < 0.5
      ) {
        return prev;
      }
      return next;
    });
    return next;
  }, []);

  const measureBoardLayout = useCallback(() => {
    const strip = boardStripRef.current;
    if (!strip) {
      return boardLayoutRef.current;
    }
    return applyBoardLayout(fitBoardPages(strip.clientWidth, stripColumnCount));
  }, [applyBoardLayout, stripColumnCount]);

  const scrollBoardToPage = useCallback(
    (page, behavior = 'auto', focusColumnIndex) => {
      const strip = boardStripRef.current;
      if (!strip) {
        return;
      }
      const layout = measureBoardLayout();
      void strip.offsetWidth;
      const nextPage = Math.min(Math.max(0, page), Math.max(0, layout.pageCount - 1));
      const maxLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
      const left = boardPageOffset(nextPage, layout, maxLeft);
      boardScrollLockRef.current = true;
      if (typeof strip.scrollTo === 'function') {
        strip.scrollTo({ left, behavior });
      } else {
        strip.scrollLeft = left;
      }
      boardPageRef.current = nextPage;
      setBoardPage(nextPage);
      // 仅分栏、且显式传入列下标时更新筛选高亮；resize/snap 不得把焦点打回第 1 列
      if (isBoard && Number.isFinite(focusColumnIndex)) {
        const focusKey = BOARD_COLUMN_KEYS[Math.min(Math.max(0, focusColumnIndex), BOARD_COLUMN_KEYS.length - 1)];
        if (focusKey) {
          setBoardFocusKey(focusKey);
        }
      }
      window.setTimeout(() => {
        boardScrollLockRef.current = false;
      }, behavior === 'smooth' ? 420 : 50);
    },
    [isBoard, measureBoardLayout]
  );

  const scrollBoardToColumn = useCallback(
    (columnIndex, behavior = 'auto') => {
      const layout = measureBoardLayout();
      const page = Math.floor(Math.max(0, columnIndex) / Math.max(1, layout.colsPerView));
      scrollBoardToPage(page, behavior, columnIndex);
    },
    [measureBoardLayout, scrollBoardToPage]
  );

  const syncBoardPage = useCallback(() => {
    if (boardScrollLockRef.current) {
      return;
    }
    const strip = boardStripRef.current;
    if (!strip) {
      return;
    }
    const layout = boardLayoutRef.current;
    if (layout.pageStride <= 0 || layout.pageCount <= 1) {
      boardPageRef.current = 0;
      setBoardPage(0);
      return;
    }
    const maxLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
    const page = nearestBoardPage(strip.scrollLeft, layout, maxLeft);
    boardPageRef.current = page;
    setBoardPage(page);
  }, []);

  const snapBoardToPage = useCallback(() => {
    if (boardScrollLockRef.current) {
      return;
    }
    const strip = boardStripRef.current;
    if (!strip) {
      return;
    }
    const layout = boardLayoutRef.current;
    if (layout.pageStride <= 0 || layout.pageCount <= 1) {
      return;
    }
    const maxLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
    const page = nearestBoardPage(strip.scrollLeft, layout, maxLeft);
    scrollBoardToPage(page, 'smooth');
  }, [scrollBoardToPage]);

  useEffect(() => {
    if (!isStrip) {
      return;
    }
    const strip = boardStripRef.current;
    if (!strip || typeof ResizeObserver === 'undefined') {
      return;
    }
    const onResize = () => {
      const prevPage = boardPageRef.current;
      measureBoardLayout();
      scrollBoardToPage(prevPage, 'auto');
    };
    boardPageRef.current = 0;
    setBoardPage(0);
    measureBoardLayout();
    scrollBoardToPage(0, 'auto');
    const ro = new ResizeObserver(onResize);
    ro.observe(strip);
    return () => ro.disconnect();
  }, [isStrip, taskView, stripColumnCount, measureBoardLayout, scrollBoardToPage]);

  // 竖向滚轮：列内列表优先；到顶/底后再按整页切换
  useEffect(() => {
    if (!isStrip) {
      return;
    }
    const strip = boardStripRef.current;
    if (!strip) {
      return;
    }
    const onWheel = event => {
      const { pageCount } = boardLayoutRef.current;
      if (pageCount <= 1) {
        return;
      }
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      if (!delta) {
        return;
      }

      const list = typeof event.target?.closest === 'function' ? event.target.closest(`.${style['change-list']}`) : null;
      if (list && Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
        const atTop = list.scrollTop <= 0;
        const atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
        if ((delta < 0 && !atTop) || (delta > 0 && !atBottom)) {
          return;
        }
      }

      const dir = delta > 0 ? 1 : -1;
      const current = boardPageRef.current;
      const next = Math.min(pageCount - 1, Math.max(0, current + dir));
      if (next === current) {
        return;
      }
      event.preventDefault();
      if (boardScrollLockRef.current) {
        return;
      }
      const { colsPerView } = boardLayoutRef.current;
      scrollBoardToPage(next, 'smooth', next * Math.max(1, colsPerView));
    };

    const onScroll = () => {
      syncBoardPage();
      if (boardSnapTimerRef.current) {
        window.clearTimeout(boardSnapTimerRef.current);
      }
      boardSnapTimerRef.current = window.setTimeout(() => {
        snapBoardToPage();
      }, 80);
    };

    strip.addEventListener('wheel', onWheel, { passive: false });
    strip.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      strip.removeEventListener('wheel', onWheel);
      strip.removeEventListener('scroll', onScroll);
      if (boardSnapTimerRef.current) {
        window.clearTimeout(boardSnapTimerRef.current);
      }
    };
  }, [isStrip, taskView, stripColumnCount, scrollBoardToPage, syncBoardPage, snapBoardToPage]);

  useEffect(() => {
    if (selectableSkills.length === 0) {
      setSelectedId(null);
      return;
    }
    setSelectedId(prev => (prev && selectableSkills.some(item => item.id === prev) ? prev : selectableSkills[0].id));
  }, [selectableSkills]);

  useEffect(() => {
    if (!focusSkillId) {
      return;
    }
    const target = selectableSkills.find(item => String(item.id) === String(focusSkillId));
    if (!target) {
      return;
    }
    if (!isBoard && !isMix) {
      const group = groups.find(item => item.children.some(child => String(child.id) === String(focusSkillId)));
      if (group) {
        setExpanded(prev => ({ ...prev, [group.id]: true }));
      }
    } else if (isBoard || isMix) {
      const columns = isMix ? mixColumns : boardColumns;
      const columnIndex = columns.findIndex(column => column.tasks.some(item => String(item.id) === String(focusSkillId)));
      if (columnIndex >= 0) {
        scrollBoardToColumn(columnIndex, 'auto');
      }
    }
    setSelectedId(String(focusSkillId));
    const timer = window.setTimeout(() => {
      const node = document.querySelector(`[data-skill-id="${CSS.escape(String(focusSkillId))}"]`);
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [focusSkillId, selectableSkills, isBoard, isMix, groups, boardColumns, mixColumns, scrollBoardToColumn]);

  const selectedSkill = useMemo(() => {
    if (!selectedId) {
      return selectableSkills[0] || null;
    }
    return selectableSkills.find(item => item.id === selectedId) || selectableSkills[0] || null;
  }, [selectedId, selectableSkills]);

  const toggleGroup = id => {
    setExpanded(prev => ({ ...prev, [id]: !(prev[id] !== false) }));
  };

  const selectSkillById = id => {
    if (id && id !== selectedId) {
      setSelectedId(id);
    }
  };

  const filterItems = useMemo(() => {
    const typed = BOARD_COLUMN_KEYS.map(key => ({
      key,
      label: formatMessage({ id: CHANGE_META[key].filterLabelKey || CHANGE_META[key].labelKey }),
      count: counts[key],
      bg: CHANGE_META[key].bg,
      color: CHANGE_META[key].color
    }));
    if (isMix) {
      return mixColumns.map(column => ({
        key: column.key,
        label: formatMessage({ id: column.labelKey }),
        count: column.tasks.length,
        bg: column.bg,
        color: column.color
      }));
    }
    if (isBoard) {
      return typed;
    }
    return [{ key: 'all', label: formatMessage({ id: 'position.skillFilterAll' }), count: skills.length }, ...typed];
  }, [counts, formatMessage, isBoard, isMix, mixColumns, skills.length]);

  const onFilterClick = key => {
    if (isMix) {
      const index = mixColumns.findIndex(item => item.key === key);
      if (index >= 0) {
        scrollBoardToColumn(index, 'smooth');
        const first = mixColumns[index].tasks[0];
        if (first) {
          selectSkillById(first.id);
        }
      }
      return;
    }
    if (isBoard) {
      const index = BOARD_COLUMN_KEYS.indexOf(key);
      if (index >= 0) {
        scrollBoardToColumn(index, 'smooth');
      }
      return;
    }
    setFilter(key);
  };

  const boardDots =
    isStrip && boardLayout.pageCount > 1 ? (
      <div className={style['board-dots']} role="tablist" aria-label={formatMessage({ id: 'position.skillListTitle' })}>
        {Array.from({ length: boardLayout.pageCount }, (_, index) => (
          <button
            key={`board-page-${index}`}
            type="button"
            role="tab"
            aria-selected={boardPage === index}
            className={classnames(style['board-dot'], boardPage === index && style['board-dot-active'])}
            onClick={() => scrollBoardToPage(index, 'smooth', index * Math.max(1, boardLayout.colsPerView))}
          />
        ))}
      </div>
    ) : null;

  return (
    <div className={style.root}>
      <Flex justify="space-between" align="center" gap={12} className={style.toolbar} wrap="wrap">
        <Flex align="center" gap={12} wrap="wrap" className={style['toolbar-main']}>
          {title ? <div className={style['toolbar-title']}>{title}</div> : null}
          <div className={style.filters}>
            {filterItems.map(item => {
              const selected = isMix ? selectedSkill?.aiExposure === MIX_COLUMNS.find(column => column.key === item.key)?.exposure : isBoard ? boardFocusKey === item.key : filter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={classnames(style.filter, selected && style['filter-selected'], item.key === 'all' && selected && style['filter-all-selected'])}
                  style={
                    item.key === 'all'
                      ? undefined
                      : {
                          background: item.bg,
                          color: item.color,
                          borderColor: selected ? item.color : 'transparent'
                        }
                  }
                  onClick={() => onFilterClick(item.key)}
                >
                  <span>{item.label}</span>
                  <span className={style['filter-count']}>{item.count}</span>
                </button>
              );
            })}
          </div>
        </Flex>
        {typeof onTaskViewChange === 'function' ? (
          <div className={style['view-toggle']} role="group" aria-label={formatMessage({ id: 'position.skillListTitle' })}>
            <button type="button" className={classnames(style['view-btn'], !isBoard && !isMix && style['view-btn-active'])} aria-pressed={!isBoard && !isMix} onClick={() => onTaskViewChange('list')}>
              {formatMessage({ id: 'position.taskView.list' })}
            </button>
            <button type="button" className={classnames(style['view-btn'], isBoard && style['view-btn-active'])} aria-pressed={isBoard} onClick={() => onTaskViewChange('board')}>
              {formatMessage({ id: 'position.taskView.board' })}
            </button>
            <button type="button" className={classnames(style['view-btn'], isMix && style['view-btn-active'])} aria-pressed={isMix} onClick={() => onTaskViewChange('mix')}>
              {formatMessage({ id: 'position.taskView.mix' })}
            </button>
          </div>
        ) : null}
      </Flex>
      <div className={style.body}>
        <div className={style['body-main']}>
          {isMix ? (
            <div className={style['change-board']}>
              <div ref={boardStripRef} className={style['change-board-grid']} style={{ '--board-col-width': `${boardLayout.colWidth}px` }}>
              {mixColumns.map(column => (
                <article key={column.key} className={style['change-col']}>
                  <header className={style['change-col-head']}>
                    <span className={style['change-badge']} style={{ background: column.bg, color: column.color }}>
                      {formatMessage({ id: column.labelKey })}
                    </span>
                    <span className={style['change-count']}>{column.tasks.length}</span>
                  </header>
                  <ul className={style['change-list']}>
                    {column.tasks.length === 0 ? (
                      <li className={style['change-empty']}>
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={formatMessage({ id: 'position.roleTasksEmpty' })} />
                      </li>
                    ) : (
                      column.tasks.map(item => {
                        const selected = item.id === selectedSkill?.id;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              data-skill-id={item.id}
                              className={classnames(style['change-item'], selected && style['change-item-selected'])}
                              onMouseEnter={() => selectSkillById(item.id)}
                              onFocus={() => selectSkillById(item.id)}
                              onClick={() => selectSkillById(item.id)}
                            >
                              <div className={style['change-item-main']}>
                                <span className={style['change-item-name']} title={item.name}>
                                  {item.name}
                                </span>
                              </div>
                              <div className={style['change-item-meta']}>
                                <ImportanceBar importanceNow={item.importanceNow} importanceYear={item.importanceYear} />
                                <span className={style['change-item-confidence']}>{formatMessage({ id: (LEVEL_META[item.confidence] || LEVEL_META.medium).labelKey })}</span>
                              </div>
                            </button>
                          </li>
                        );
                      })
                    )}
                  </ul>
                </article>
              ))}
              </div>
              {boardDots}
            </div>
          ) : isBoard ? (
            <div className={style['change-board']}>
              <div
                ref={boardStripRef}
                className={style['change-board-grid']}
                style={{ '--board-col-width': `${boardLayout.colWidth}px` }}
              >
                {boardColumns.map(column => (
                  <article key={column.key} className={style['change-col']}>
                    <header className={style['change-col-head']}>
                      <span className={style['change-badge']} style={{ background: column.meta.bg, color: column.meta.color }}>
                        {formatMessage({ id: column.meta.labelKey })}
                      </span>
                      <span className={style['change-count']}>{column.tasks.length}</span>
                    </header>
                    <p className={style['change-col-desc']}>{formatMessage({ id: `position.boardDesc.${column.key}` })}</p>
                    <ul className={style['change-list']}>
                      {column.tasks.length === 0 ? (
                        <li className={style['change-empty']}>
                          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={formatMessage({ id: 'position.roleTasksEmpty' })} />
                        </li>
                      ) : (
                        column.tasks.map(item => {
                          const selected = item.id === selectedSkill?.id;
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                data-skill-id={item.id}
                                className={classnames(style['change-item'], selected && style['change-item-selected'])}
                                onMouseEnter={() => selectSkillById(item.id)}
                                onFocus={() => selectSkillById(item.id)}
                                onClick={() => selectSkillById(item.id)}
                              >
                                <div className={style['change-item-main']}>
                                  {item.activityCode ? <span className={style['change-item-code']}>{item.activityCode}</span> : null}
                                  <span className={style['change-item-name']} title={item.name}>
                                    {item.name}
                                  </span>
                                </div>
                                <div className={style['change-item-meta']}>
                                  <ImportanceBar importanceNow={item.importanceNow} importanceYear={item.importanceYear} />
                                  <span className={style['change-item-confidence']}>{formatMessage({ id: (LEVEL_META[item.confidence] || LEVEL_META.medium).labelKey })}</span>
                                </div>
                              </button>
                            </li>
                          );
                        })
                      )}
                    </ul>
                  </article>
                ))}
              </div>
              {boardDots}
            </div>
          ) : (
            <div className={style.table}>
              <ActivityTaskTable
                maxBodyHeight={PINNED_SCROLL_MAX_HEIGHT}
                groups={groups}
                columns={[
                  <span>
                    {formatMessage({ id: 'position.activityColumn' })}
                    {' / '}
                    {formatMessage({ id: 'position.taskColumn' })}
                  </span>,
                  <Tooltip title={formatMessage({ id: 'position.skillChangeColumnTip' })}>
                    <span className={style['head-tip']}>{formatMessage({ id: 'position.skillChangeColumn' })}</span>
                  </Tooltip>,
                  <Tooltip styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line' }}>{formatMessage({ id: 'position.skillImportanceColumnTip' })}</div>}>
                    <span className={style['head-tip']}>{formatMessage({ id: 'position.skillImportanceColumn' })}</span>
                  </Tooltip>,
                  <Tooltip styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line' }}>{formatMessage({ id: 'position.confidenceTip' })}</div>}>
                    <span className={style['head-tip']}>{formatMessage({ id: 'position.confidence' })}</span>
                  </Tooltip>
                ]}
                expanded={expanded}
                onToggle={toggleGroup}
                selectedId={selectedSkill?.id}
                onSelect={item => selectSkillById(item.id)}
                onHover={item => selectSkillById(item.id)}
                empty={<Empty description={formatMessage({ id: 'position.roleTasksEmpty' })} />}
                renderPrimary={item => <span data-skill-id={item.id}>{item.name}</span>}
                renderSecondary={item => (
                  <div className={style['change-cell']}>
                    <ChangeTag change={item.change} />
                  </div>
                )}
                renderMetric={item => <ImportanceBar importanceNow={item.importanceNow} importanceYear={item.importanceYear} />}
                renderTrailing={item => formatMessage({ id: (LEVEL_META[item.confidence] || LEVEL_META.medium).labelKey })}
              />
            </div>
          )}
          {selectedSkill ? <SkillPreview skill={selectedSkill} /> : null}
        </div>
      </div>
    </div>
  );
});

export default SkillList;
