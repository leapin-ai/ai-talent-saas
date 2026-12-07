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
  const boardStripRef = useRef(null);
  const boardPageRef = useRef(0);
  const boardWheelLockRef = useRef(false);

  const skills = useMemo(() => normalizeSkills(skill), [skill]);
  const counts = useMemo(() => countByChange(skills), [skills]);
  const isBoard = taskView === 'board';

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
    if (isBoard) {
      return boardColumns.flatMap(column => column.tasks);
    }
    return groups.flatMap(group => group.children);
  }, [isBoard, boardColumns, groups]);

  const scrollBoardTo = useCallback((index, behavior = 'smooth') => {
    const strip = boardStripRef.current;
    if (!strip) {
      return;
    }
    const column = strip.children[index];
    if (column && typeof column.scrollIntoView === 'function') {
      column.scrollIntoView({ behavior, inline: 'start', block: 'nearest' });
    }
    boardPageRef.current = index;
    setBoardPage(index);
  }, []);

  const syncBoardPage = useCallback(() => {
    const strip = boardStripRef.current;
    if (!strip || !strip.children.length) {
      return;
    }
    const scrollLeft = strip.scrollLeft;
    let nearest = 0;
    let nearestDist = Number.POSITIVE_INFINITY;
    Array.from(strip.children).forEach((child, index) => {
      const dist = Math.abs(child.offsetLeft - scrollLeft);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = index;
      }
    });
    boardPageRef.current = nearest;
    setBoardPage(nearest);
  }, []);

  // 竖向滚轮：列内列表优先；到顶/底后再按列平滑切换（需非 passive）
  useEffect(() => {
    if (!isBoard) {
      return;
    }
    const strip = boardStripRef.current;
    if (!strip) {
      return;
    }
    const onWheel = event => {
      const pageCount = strip.children.length;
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
      if (boardWheelLockRef.current) {
        return;
      }
      boardWheelLockRef.current = true;
      scrollBoardTo(next, 'smooth');
      window.setTimeout(() => {
        boardWheelLockRef.current = false;
      }, 480);
    };
    strip.addEventListener('wheel', onWheel, { passive: false });
    return () => strip.removeEventListener('wheel', onWheel);
  }, [isBoard, boardColumns.length, scrollBoardTo]);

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
    if (!isBoard) {
      const group = groups.find(item => item.children.some(child => String(child.id) === String(focusSkillId)));
      if (group) {
        setExpanded(prev => ({ ...prev, [group.id]: true }));
      }
    } else {
      const columnIndex = boardColumns.findIndex(column => column.tasks.some(item => String(item.id) === String(focusSkillId)));
      if (columnIndex >= 0) {
        scrollBoardTo(columnIndex);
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
  }, [focusSkillId, selectableSkills, isBoard, groups, boardColumns, scrollBoardTo]);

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
    if (isBoard) {
      return typed;
    }
    return [{ key: 'all', label: formatMessage({ id: 'position.skillFilterAll' }), count: skills.length }, ...typed];
  }, [counts, formatMessage, isBoard, skills.length]);

  const onFilterClick = key => {
    if (isBoard) {
      const index = BOARD_COLUMN_KEYS.indexOf(key);
      if (index >= 0) {
        scrollBoardTo(index);
      }
      return;
    }
    setFilter(key);
  };

  return (
    <div className={style.root}>
      <Flex justify="space-between" align="center" gap={12} className={style.toolbar} wrap="wrap">
        <Flex align="center" gap={12} wrap="wrap" className={style['toolbar-main']}>
          {title ? <div className={style['toolbar-title']}>{title}</div> : null}
          <div className={style.filters}>
            {filterItems.map(item => {
              const selected = isBoard ? boardPage === BOARD_COLUMN_KEYS.indexOf(item.key) : filter === item.key;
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
            <button type="button" className={classnames(style['view-btn'], !isBoard && style['view-btn-active'])} aria-pressed={!isBoard} onClick={() => onTaskViewChange('list')}>
              {formatMessage({ id: 'position.taskView.list' })}
            </button>
            <button type="button" className={classnames(style['view-btn'], isBoard && style['view-btn-active'])} aria-pressed={isBoard} onClick={() => onTaskViewChange('board')}>
              {formatMessage({ id: 'position.taskView.board' })}
            </button>
          </div>
        ) : null}
      </Flex>
      <div className={style.body}>
        <div className={style['body-main']}>
          {isBoard ? (
            <div className={style['change-board']}>
              <div ref={boardStripRef} className={style['change-board-grid']} onScroll={syncBoardPage}>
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
        {isBoard ? (
          <div className={style['board-dots']} role="tablist" aria-label={formatMessage({ id: 'position.skillListTitle' })}>
            {boardColumns.map((column, index) => (
              <button key={column.key} type="button" role="tab" aria-selected={boardPage === index} className={classnames(style['board-dot'], boardPage === index && style['board-dot-active'])} onClick={() => scrollBoardTo(index)} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
});

export default SkillList;
