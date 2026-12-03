import { useEffect, useMemo, useState } from 'react';
import { App, Button, Empty, Flex, Typography } from 'antd';
import Tooltip from '../../commons/ResponsiveTooltip';
import { MdOutlineEdit } from 'react-icons/md';
import { Card } from '@kne/react-box';
import '@kne/react-box/dist/index.css';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import classnames from 'classnames';
import ActivityTaskTable from '@components/ActivityTaskTable';
import { PINNED_SCROLL_MAX_HEIGHT } from '@components/PinnedScrollPanel';
import withLocale from './withLocale';
import ProfileEvidence from './ProfileEvidence';
import KeySkillChanges from './KeySkillChanges';
import { ReadinessFormInner, PriorityGapsFormInner, KeySkillGapsFormInner, TaskReadinessFormInner } from './FormInner';
import { CapabilityStatusCard } from '@components/Position/Detail/TalentSkillAnalysis';
import style from './style.module.scss';
import iconClipboard from './assets/icon-clipboard.svg';

const padRank = rank => String(rank).padStart(2, '0');

const parseActivityGroup = raw => {
  const text = String(raw || '').trim();
  if (!text) {
    return { code: '', title: '' };
  }
  const matched = text.match(/^([A-Za-z]?\d{1,3})\s*[·.\-–—:]?\s+(.+)$/);
  if (matched) {
    return { code: matched[1].toUpperCase(), title: matched[2].trim() };
  }
  if (/^[A-Za-z]?\d{1,3}$/.test(text)) {
    return { code: text.toUpperCase(), title: '' };
  }
  return { code: '', title: text };
};

const resolveStatus = row => {
  if (row?.status) {
    return STATUS_META[row.status] ? row.status : 'unknown';
  }
  const current = Number(row?.current) || 0;
  const required = Number(row?.required) || 0;
  if (current > required) {
    return 'above';
  }
  if (current === required) {
    return 'onTarget';
  }
  if (required - current >= 2) {
    return 'critical';
  }
  return 'gap';
};

const STATUS_META = {
  critical: { tone: 'status-critical', labelKey: 'talentProfile.statusBuilding' },
  gap: { tone: 'status-gap', labelKey: 'talentProfile.statusBuilding' },
  onTarget: { tone: 'status-on-target', labelKey: 'talentProfile.statusOnTrack' },
  above: { tone: 'status-above', labelKey: 'talentProfile.statusAhead' },
  unknown: { tone: 'status-unknown', labelKey: 'talentProfile.statusUnknown' }
};

// 筛选条与设计稿一致：领先 / 正轨 / 建设中 / 未知（建设中=严重差距+差距）
const STATUS_FILTER_KEYS = ['ahead', 'on_track', 'building', 'unknown'];

const STATUS_FILTER_META = {
  ahead: { tone: 'status-above', labelKey: 'talentProfile.statusAhead', statuses: ['above'] },
  on_track: { tone: 'status-on-target', labelKey: 'talentProfile.statusOnTrack', statuses: ['onTarget'] },
  building: { tone: 'status-gap', labelKey: 'talentProfile.statusBuilding', statuses: ['critical', 'gap'] },
  unknown: { tone: 'status-unknown', labelKey: 'talentProfile.statusUnknown', statuses: ['unknown'] }
};

// 顶部指标 / 筛选一次可对应多个底层状态
const METRIC_STATUS_GROUPS = {
  belowTarget: ['critical', 'gap'],
  atOrAbove: ['onTarget', 'above'],
  ahead: STATUS_FILTER_META.ahead.statuses,
  on_track: STATUS_FILTER_META.on_track.statuses,
  building: STATUS_FILTER_META.building.statuses
};

const resolveFilterStatuses = filter => METRIC_STATUS_GROUPS[filter] || STATUS_FILTER_META[filter]?.statuses || [filter];

const CONFIDENCE_KEYS = {
  high: 'talentProfile.confidenceHigh',
  medium: 'talentProfile.confidenceMedium',
  low: 'talentProfile.confidenceLow'
};

/** 档位字符串，或 person/assess.level_confidence（0–1）：≤0.45 low，>0.45 且 <0.8 medium，≥0.8 high */
const normalizeConfidence = value => {
  if (value == null || value === '') {
    return null;
  }
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    if (key === 'high' || key === 'medium' || key === 'low') {
      return key;
    }
  }
  const n = Number(value);
  if (Number.isFinite(n) && String(value).trim() !== '') {
    if (n <= 0.45) {
      return 'low';
    }
    if (n < 0.8) {
      return 'medium';
    }
    return 'high';
  }
  return null;
};

const SkillProgress = ({ current, required, unknown }) => {
  const max = Math.max(5, Number(required) || 5, Number(current) || 0);
  const currentPct = unknown ? 0 : Math.min(100, ((Number(current) || 0) / max) * 100);
  const requiredPct = Math.min(100, ((Number(required) || 0) / max) * 100);
  const gap = !unknown && Number(required) > Number(current);
  const gapLeft = Math.min(currentPct, requiredPct);
  const gapWidth = Math.max(0, requiredPct - currentPct);

  return (
    <div className={style['skill-bar']}>
      <div className={style['skill-bar-track']}>
        <div className={style['skill-bar-fill']} style={{ width: `${currentPct}%` }} />
        {gap ? <div className={style['skill-bar-gap']} style={{ left: `${gapLeft}%`, width: `${gapWidth}%` }} /> : null}
        <div className={style['skill-bar-mark']} style={{ left: `${requiredPct}%` }} />
      </div>
    </div>
  );
};

const deriveFromRows = rows => {
  const list = rows || [];
  if (!list.length) {
    return { readiness: 0, metrics: { criticalGaps: 0, atOrAbove: 0, monthsToClose: null }, priorityGaps: [] };
  }
  let sum = 0;
  let criticalGaps = 0;
  let atOrAbove = 0;
  const gaps = [];
  list.forEach(row => {
    const current = Number(row.current) || 0;
    const required = Number(row.required) || 0;
    const status = resolveStatus(row);
    const ratio = required > 0 ? Math.min(1, current / required) : current > 0 ? 1 : 0;
    sum += ratio;
    if (status === 'critical' || status === 'gap') {
      criticalGaps += status === 'critical' ? 1 : 0;
      gaps.push({
        rank: gaps.length + 1,
        title: row.title,
        description: '',
        current,
        required,
        delta: required - current
      });
    }
    if (status === 'onTarget' || status === 'above') {
      atOrAbove += 1;
    }
  });
  gaps.sort((a, b) => b.delta - a.delta);
  const topGaps = gaps.slice(0, 3).map((item, index) => ({ ...item, rank: index + 1 }));
  return {
    readiness: Math.round((sum / list.length) * 100),
    metrics: {
      criticalGaps: list.filter(row => resolveStatus(row) === 'critical').length || criticalGaps,
      atOrAbove,
      monthsToClose: topGaps.length ? Math.max(3, topGaps.reduce((acc, g) => acc + g.delta, 0) * 2) : null
    },
    priorityGaps: topGaps
  };
};

const ProfileReadiness = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo@useFormModal', 'components-core:Global@useGlobalValue']
})(
  withLocale(({ remoteModules, positionId, employeeId, displayName, readOnly, analysisOverride, onSaveAnalysis, showLooksWrong = false, apis: apisProp }) => {
    const [usePreset, useFormModal, useGlobalValue] = remoteModules;
    const { ajax, apis: presetApis } = usePreset();
    // 免登录分享页传入公开接口，结构与 preset apis 一致
    const apis = apisProp || presetApis;
    const formModal = useFormModal();
    const { message } = App.useApp();
    const { formatMessage } = useIntl();
    const themeColor = useGlobalValue('themeToken')?.colorPrimary;
    const [rows, setRows] = useState(null);
    const [analysis, setAnalysis] = useState(null);
    const [error, setError] = useState('');
    const [selectedId, setSelectedId] = useState(null);
    const [statusFilter, setStatusFilter] = useState('all');
    const [expanded, setExpanded] = useState({});
    const [reloadKey, setReloadKey] = useState(0);
    const [positionTasks, setPositionTasks] = useState(null);
    const hasDraftSkills = Array.isArray(analysisOverride?.skills) && analysisOverride.skills.length > 0;

    useEffect(() => {
      const tasksApi = apis?.talentSaas?.tenant?.position?.tasks;
      if (!positionId || !tasksApi) {
        setPositionTasks(null);
        return;
      }
      let cancelled = false;
      ajax(Object.assign({}, tasksApi, { params: { positionId: String(positionId) } }))
        .then(({ data: resData }) => {
          if (!cancelled) {
            setPositionTasks(resData?.code === 0 ? resData.data?.pageData || [] : []);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPositionTasks([]);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [ajax, apis, positionId]);

    useEffect(() => {
      let cancelled = false;
      const load = async () => {
        if (!positionId || !employeeId) {
          setRows([]);
          return;
        }
        const taskApi = apis?.talentSaas?.tenant?.position?.taskReadiness;
        const analysisApi = apis?.talentSaas?.tenant?.position?.skillAnalysisDetail;
        try {
          const tasks = [];
          if (taskApi) {
            tasks.push(ajax(Object.assign({}, taskApi, { params: { positionId, employeeId } })));
          } else {
            tasks.push(Promise.resolve({ data: { code: 0, data: { pageData: [] } } }));
          }
          if (analysisApi) {
            tasks.push(ajax(Object.assign({}, analysisApi, { params: { positionId, employeeId } })));
          } else {
            tasks.push(Promise.resolve({ data: { code: 0, data: null } }));
          }
          const [taskRes, analysisRes] = await Promise.all(tasks);
          if (cancelled) {
            return;
          }
          if (taskRes?.data?.code !== 0) {
            setError(taskRes?.data?.msg || formatMessage({ id: 'talentProfile.readinessLoadFailed' }));
            setRows([]);
          } else {
            setRows(taskRes.data.data?.pageData || []);
            setError('');
          }
          if (analysisRes?.data?.code === 0) {
            setAnalysis(analysisRes.data.data?.analysis || analysisRes.data.data || null);
          }
        } catch (e) {
          if (!cancelled) {
            setError(e.message || formatMessage({ id: 'talentProfile.readinessLoadFailed' }));
            setRows([]);
          }
        }
      };
      load();
      return () => {
        cancelled = true;
      };
    }, [ajax, apis, employeeId, formatMessage, positionId, reloadKey]);

    const derived = useMemo(() => deriveFromRows(rows || []), [rows]);
    const effectiveAnalysis = analysisOverride || analysis;
    const readiness = effectiveAnalysis?.readiness != null ? effectiveAnalysis.readiness : derived.readiness;
    const metrics = effectiveAnalysis?.metrics || derived.metrics;
    const priorityGaps = Array.isArray(effectiveAnalysis?.priorityGaps) && effectiveAnalysis.priorityGaps.length ? effectiveAnalysis.priorityGaps : derived.priorityGaps;
    const summary = effectiveAnalysis?.summary || '';
    const keySkillGaps = Array.isArray(effectiveAnalysis?.keySkillGaps) ? effectiveAnalysis.keySkillGaps : [];

    // 审核草稿 / 已落库 skillAnalysis.skills：接口 taskReadiness 为空时用 skills 预览未来任务表
    const overrideSkillRows = useMemo(() => {
      const skills = effectiveAnalysis?.skills;
      if (!Array.isArray(skills) || !skills.length) {
        return null;
      }
      const toNumericTaskId = value => {
        if (value == null || value === '') {
          return null;
        }
        const text = String(value).trim();
        // positionTask.id 为 bigint；skill-* 等字符串 id 不能当作 taskId
        return /^\d+$/.test(text) ? text : null;
      };
      // 草稿 skills 只按标题借用岗位任务的分组与顺序；不带 taskId，证据仍取草稿
      // 有岗位任务时，个人任务 = 岗位任务 − AI 新兴任务，对不上岗位任务的丢弃
      const scopeToPositionTasks = Array.isArray(positionTasks) && positionTasks.length > 0;
      const taskOrder = new Map(
        (positionTasks || []).map((task, index) => [
          String(task.title || '')
            .trim()
            .toLowerCase(),
          { task, index }
        ])
      );
      return skills
        .map((item, index) => {
          if (!item || typeof item !== 'object') {
            return null;
          }
          const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : typeof item.name === 'string' ? item.name.trim() : '';
          if (!title) {
            return null;
          }
          const matched = taskOrder.get(title.toLowerCase());
          if (scopeToPositionTasks && (!matched || matched.task.changeTag === 'ai_emerging')) {
            return null;
          }
          const ownGroup = typeof item.activityGroup === 'string' && item.activityGroup.trim() ? item.activityGroup.trim() : [item.activityCode, item.activityTitle].filter(Boolean).join(' · ');
          const activityGroup = ownGroup || matched?.task?.activityGroup || '';
          const taskId = toNumericTaskId(item.taskId);
          return {
            id: item.id || (taskId ? `task-${taskId}` : `draft-skill-${index}`),
            taskId,
            title,
            activityGroup,
            current: item.current ?? 0,
            required: item.required ?? 0,
            status: item.status,
            confidence: normalizeConfidence(item.confidence),
            evidence: item.evidence || '',
            sortIndex: matched ? matched.index : Number.MAX_SAFE_INTEGER
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.sortIndex - b.sortIndex);
    }, [effectiveAnalysis, positionTasks]);

    // 审核草稿有 skills 时以草稿为准（完成/审批会按草稿替换就绪度）；
    // 否则真实 taskReadiness 行优先，skillAnalysis.skills 兜底（完成/审批后常见）
    // 接口行不含 evidence 文案，按 title/name 从 skills 合并，供右侧「所用证据」展示
    const displayRows = useMemo(() => {
      const apiRows = rows || [];
      const skillRows = overrideSkillRows || [];
      if (!apiRows.length || hasDraftSkills) {
        return skillRows;
      }
      const evidenceByTitle = new Map();
      const confidenceByTitle = new Map();
      skillRows.forEach(item => {
        const key = String(item.title || '')
          .trim()
          .toLowerCase();
        if (!key) {
          return;
        }
        if (item.evidence) {
          evidenceByTitle.set(key, item.evidence);
        }
        if (normalizeConfidence(item.confidence)) {
          confidenceByTitle.set(key, normalizeConfidence(item.confidence));
        }
      });
      (effectiveAnalysis?.skills || []).forEach(item => {
        if (!item || typeof item !== 'object') {
          return;
        }
        const key = String(item.title || item.name || '')
          .trim()
          .toLowerCase();
        if (!key) {
          return;
        }
        if (item.evidence != null && item.evidence !== '' && !evidenceByTitle.has(key)) {
          const evidence = typeof item.evidence === 'string' ? item.evidence.trim() : item.evidence;
          if (evidence && !(Array.isArray(evidence) && evidence.length === 0)) {
            evidenceByTitle.set(key, evidence);
          }
        }
        const confidence = normalizeConfidence(item.confidence);
        if (confidence && !confidenceByTitle.has(key)) {
          confidenceByTitle.set(key, confidence);
        }
      });
      return apiRows.map(item => {
        const key = String(item.title || '')
          .trim()
          .toLowerCase();
        const patch = {};
        const evidence = item.evidence || evidenceByTitle.get(key) || '';
        if (evidence) {
          patch.evidence = evidence;
        }
        const confidence = normalizeConfidence(item.confidence) || confidenceByTitle.get(key) || null;
        if (confidence) {
          patch.confidence = confidence;
        } else if (!normalizeConfidence(item.confidence)) {
          patch.confidence = null;
        }
        return Object.keys(patch).length ? Object.assign({}, item, patch) : item;
      });
    }, [rows, overrideSkillRows, effectiveAnalysis, hasDraftSkills]);

    const rawStatusCounts = useMemo(() => {
      const counts = { critical: 0, gap: 0, onTarget: 0, above: 0, unknown: 0 };
      (displayRows || []).forEach(item => {
        const key = resolveStatus(item);
        if (counts[key] != null) {
          counts[key] += 1;
        }
      });
      return counts;
    }, [displayRows]);

    const statusCounts = useMemo(
      () => ({
        ahead: rawStatusCounts.above,
        on_track: rawStatusCounts.onTarget,
        building: rawStatusCounts.critical + rawStatusCounts.gap,
        unknown: rawStatusCounts.unknown
      }),
      [rawStatusCounts]
    );

    // 建设中 / 已对齐 只按未来任务状态实时计算，不读 skillAnalysis.metrics 里存的值
    const taskMetrics = useMemo(
      () => ({
        criticalGaps: rawStatusCounts.critical + rawStatusCounts.gap,
        atOrAbove: rawStatusCounts.onTarget + rawStatusCounts.above
      }),
      [rawStatusCounts]
    );
    const displayMetrics = Object.assign({}, metrics, taskMetrics);

    const renderAiLevelTip = (item, unknown) => {
      const isLevel = value => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 5;
      if (!isLevel(item.required)) {
        return null;
      }
      const required = Number(item.required);
      const values = {
        required: formatMessage({ id: `talentProfile.aiLevel.${required}` }),
        requiredDesc: formatMessage({ id: `talentProfile.aiLevelDesc.${required}` })
      };
      if (unknown || !isLevel(item.current)) {
        return formatMessage({ id: 'talentProfile.aiLevelTip.unknown' }, values);
      }
      const current = Number(item.current);
      const tone = current < required ? 'below' : current > required ? 'above' : 'same';
      return formatMessage(
        { id: `talentProfile.aiLevelTip.${tone}` },
        Object.assign(values, {
          current: formatMessage({ id: `talentProfile.aiLevel.${current}` }),
          currentDesc: formatMessage({ id: `talentProfile.aiLevelDesc.${current}` }),
          delta: required - current
        })
      );
    };

    const buildGroups = list => {
      const map = new Map();
      (list || []).forEach(item => {
        const key = item.activityGroup || '';
        if (!map.has(key)) {
          map.set(key, []);
        }
        map.get(key).push(item);
      });
      return [...map.entries()].map(([key, children], index) => {
        const parsed = parseActivityGroup(key);
        return {
          id: key || 'ungrouped',
          code: parsed.code || `A${String(index + 1).padStart(2, '0')}`,
          title: parsed.title || key || formatMessage({ id: 'talentProfile.task' }),
          countLabel: formatMessage({ id: 'talentProfile.activityTaskCount' }, { count: children.length }),
          children
        };
      });
    };

    const groups = useMemo(
      () => buildGroups(statusFilter === 'all' ? displayRows : (displayRows || []).filter(item => resolveFilterStatuses(statusFilter).includes(resolveStatus(item)))),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [displayRows, statusFilter, formatMessage]
    );

    useEffect(() => {
      const flat = groups.flatMap(group => group.children);
      if (!flat.length) {
        setSelectedId(null);
        return;
      }
      setSelectedId(prev => (prev && flat.some(item => item.id === prev) ? prev : flat[0].id));
    }, [groups]);

    const enrichTask = task => {
      if (!task) {
        return null;
      }
      const status = resolveStatus(task);
      const meta = STATUS_META[status] || STATUS_META.gap;
      const confidence = normalizeConfidence(task.confidence);
      return {
        ...task,
        status,
        statusTone: meta.tone,
        statusLabel: formatMessage({ id: meta.labelKey }),
        confidence,
        confidenceLabel: confidence ? formatMessage({ id: CONFIDENCE_KEYS[confidence] || CONFIDENCE_KEYS.medium }) : null
      };
    };

    const selectedTask = useMemo(() => {
      const flat = groups.flatMap(group => group.children);
      const found = flat.find(item => item.id === selectedId) || flat[0] || null;
      return enrichTask(found);
      // enrichTask 依赖 formatMessage / resolveStatus，与 groups、selectedId 同步即可
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [groups, selectedId, formatMessage]);

    // 打印：左侧全部任务一对多展开证据，不只当前选中项
    const printTasks = useMemo(() => {
      return groups
        .flatMap(group => group.children)
        .map(enrichTask)
        .filter(Boolean);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [groups, formatMessage]);

    if (!positionId && !effectiveAnalysis) {
      return <Empty description={formatMessage({ id: 'talentProfile.readinessNoPosition' })} />;
    }
    // 有草稿 skills 时可直接预览，不必等 taskReadiness 接口
    if (rows == null && positionId && !overrideSkillRows?.length) {
      return null;
    }
    // 岗位任务未返回前不展示草稿，避免先闪出未过滤的任务
    if (hasDraftSkills && positionId && apis?.talentSaas?.tenant?.position?.tasks && positionTasks == null) {
      return null;
    }

    const toggleGroup = id => {
      setExpanded(prev => ({ ...prev, [id]: !(prev[id] !== false) }));
    };

    const openEditReadiness = () => {
      if (readOnly) {
        return;
      }
      const useLocalSave = typeof onSaveAnalysis === 'function';
      const isDraftEmployee = employeeId && String(employeeId).startsWith('draft-');
      if (!useLocalSave && (!positionId || !employeeId || isDraftEmployee)) {
        return;
      }
      const saveApi = apis?.talentSaas?.tenant?.position?.skillAnalysisSave;
      if (!useLocalSave && !saveApi) {
        message.error(formatMessage({ id: 'talentProfile.editReadinessFailed' }));
        return;
      }
      formModal({
        title: formatMessage({ id: 'talentProfile.editReadiness' }),
        size: 'small',
        formProps: {
          data: {
            readiness: readiness ?? 0,
            summary: summary || '',
            metrics: {
              monthsToClose: metrics?.monthsToClose ?? null
            }
          },
          onSubmit: async formData => {
            const nextMetrics = Object.assign({}, formData.metrics, taskMetrics);
            const nextAnalysis = Object.assign({}, effectiveAnalysis || analysis || {}, {
              readiness: formData.readiness,
              summary: formData.summary,
              metrics: nextMetrics,
              priorityGaps: priorityGaps || [],
              skills: effectiveAnalysis?.skills || analysis?.skills || [],
              developmentPlan: effectiveAnalysis?.developmentPlan || analysis?.developmentPlan || null
            });
            if (useLocalSave) {
              await onSaveAnalysis(nextAnalysis);
              message.success(formatMessage({ id: 'talentProfile.editReadinessSuccess' }));
              return;
            }
            const { data: resData } = await ajax(
              Object.assign({}, saveApi, {
                data: {
                  positionId: String(positionId),
                  employeeId: String(employeeId),
                  readiness: formData.readiness,
                  summary: formData.summary,
                  metrics: nextMetrics,
                  priorityGaps: nextAnalysis.priorityGaps,
                  skills: nextAnalysis.skills,
                  developmentPlan: nextAnalysis.developmentPlan
                }
              })
            );
            if (resData.code !== 0) {
              throw new Error(resData.msg || formatMessage({ id: 'talentProfile.editReadinessFailed' }));
            }
            message.success(formatMessage({ id: 'talentProfile.editReadinessSuccess' }));
            setReloadKey(key => key + 1);
          }
        },
        children: <ReadinessFormInner />
      });
    };

    const openEditPriorityGaps = () => {
      if (readOnly) {
        return;
      }
      const useLocalSave = typeof onSaveAnalysis === 'function';
      const isDraftEmployee = employeeId && String(employeeId).startsWith('draft-');
      if (!useLocalSave && (!positionId || !employeeId || isDraftEmployee)) {
        return;
      }
      const saveApi = apis?.talentSaas?.tenant?.position?.skillAnalysisSave;
      if (!useLocalSave && !saveApi) {
        message.error(formatMessage({ id: 'talentProfile.editPriorityGapsFailed' }));
        return;
      }
      formModal({
        title: formatMessage({ id: 'talentProfile.editPriorityGaps' }),
        size: 'small',
        formProps: {
          data: {
            priorityGaps: (priorityGaps || []).map((gap, index) => ({
              rank: gap.rank || index + 1,
              title: gap.title || '',
              description: gap.description || '',
              current: gap.current ?? null,
              required: gap.required ?? null
            }))
          },
          onSubmit: async formData => {
            const nextGaps = formData.priorityGaps || [];
            const nextAnalysis = Object.assign({}, effectiveAnalysis || analysis || {}, {
              readiness,
              summary,
              metrics,
              priorityGaps: nextGaps,
              skills: effectiveAnalysis?.skills || analysis?.skills || [],
              developmentPlan: effectiveAnalysis?.developmentPlan || analysis?.developmentPlan || null
            });
            if (useLocalSave) {
              await onSaveAnalysis(nextAnalysis);
              message.success(formatMessage({ id: 'talentProfile.editPriorityGapsSuccess' }));
              return;
            }
            const { data: resData } = await ajax(
              Object.assign({}, saveApi, {
                data: {
                  positionId: String(positionId),
                  employeeId: String(employeeId),
                  readiness: nextAnalysis.readiness,
                  summary: nextAnalysis.summary,
                  metrics: nextAnalysis.metrics,
                  priorityGaps: nextGaps,
                  skills: nextAnalysis.skills,
                  developmentPlan: nextAnalysis.developmentPlan
                }
              })
            );
            if (resData.code !== 0) {
              throw new Error(resData.msg || formatMessage({ id: 'talentProfile.editPriorityGapsFailed' }));
            }
            message.success(formatMessage({ id: 'talentProfile.editPriorityGapsSuccess' }));
            setReloadKey(key => key + 1);
          }
        },
        children: <PriorityGapsFormInner />
      });
    };

    const openEditKeySkillGaps = () => {
      if (readOnly) {
        return;
      }
      const useLocalSave = typeof onSaveAnalysis === 'function';
      const isDraftEmployee = employeeId && String(employeeId).startsWith('draft-');
      if (!useLocalSave && (!positionId || !employeeId || isDraftEmployee)) {
        return;
      }
      const saveApi = apis?.talentSaas?.tenant?.position?.skillAnalysisSave;
      if (!useLocalSave && !saveApi) {
        message.error(formatMessage({ id: 'talentProfile.editKeySkillFailed' }));
        return;
      }
      formModal({
        title: formatMessage({ id: 'talentProfile.editKeySkillChanges' }),
        size: 'small',
        formProps: {
          data: {
            keySkillGaps: keySkillGaps.map((item, index) => ({
              rank: item.rank || index + 1,
              category: item.category || undefined,
              skillNow: item.skillNow || [],
              skillFuture: item.skillFuture || item.name || '',
              primaryTask: item.primaryTask || '',
              score: item.score ?? null,
              alsoOnTasks: item.alsoOnTasks || []
            }))
          },
          onSubmit: async formData => {
            const nextKeySkillGaps = (formData.keySkillGaps || []).map((item, index) => {
              const skillFuture = (item.skillFuture || '').trim();
              const skillNow = (item.skillNow || []).map(skill => String(skill).trim()).filter(Boolean);
              return {
                rank: item.rank || index + 1,
                category: item.category || '',
                name: skillFuture,
                skillNow,
                skillFuture,
                evolution: skillNow.length ? skillNow.map(skill => `${skill} → ${skillFuture}`) : [`（新增）→ ${skillFuture}`],
                score: item.score ?? null,
                primaryTask: item.primaryTask || '',
                alsoOnTasks: (item.alsoOnTasks || []).map(task => String(task).trim()).filter(Boolean)
              };
            });
            const nextAnalysis = Object.assign({}, effectiveAnalysis || analysis || {}, {
              readiness,
              summary,
              metrics,
              priorityGaps: priorityGaps || [],
              keySkillGaps: nextKeySkillGaps,
              skills: effectiveAnalysis?.skills || analysis?.skills || [],
              developmentPlan: effectiveAnalysis?.developmentPlan || analysis?.developmentPlan || null
            });
            if (useLocalSave) {
              await onSaveAnalysis(nextAnalysis);
              message.success(formatMessage({ id: 'talentProfile.editKeySkillSuccess' }));
              return;
            }
            const { data: resData } = await ajax(
              Object.assign({}, saveApi, {
                data: {
                  positionId: String(positionId),
                  employeeId: String(employeeId),
                  readiness: nextAnalysis.readiness,
                  summary: nextAnalysis.summary,
                  metrics: nextAnalysis.metrics,
                  priorityGaps: nextAnalysis.priorityGaps,
                  keySkillGaps: nextKeySkillGaps,
                  skills: nextAnalysis.skills,
                  developmentPlan: nextAnalysis.developmentPlan
                }
              })
            );
            if (resData.code !== 0) {
              throw new Error(resData.msg || formatMessage({ id: 'talentProfile.editKeySkillFailed' }));
            }
            message.success(formatMessage({ id: 'talentProfile.editKeySkillSuccess' }));
            setReloadKey(key => key + 1);
          }
        },
        children: <KeySkillGapsFormInner />
      });
    };

    const openEditFutureTasks = async () => {
      if (readOnly || !positionId || !employeeId || String(employeeId).startsWith('draft-')) {
        return;
      }
      const replaceApi = apis?.talentSaas?.tenant?.position?.taskReadinessReplace;
      const tasksApi = apis?.talentSaas?.tenant?.position?.tasks;
      if (!replaceApi) {
        message.error(formatMessage({ id: 'talentProfile.editFutureTasksFailed' }));
        return;
      }

      let taskRows = (rows || []).map(item => ({
        id: item.id || null,
        taskId: item.taskId,
        title: item.title || '',
        activityGroup: item.activityGroup || '',
        current: item.current ?? 0,
        required: item.required ?? 0,
        status: item.status || 'gap',
        confidence: item.confidence || 'medium'
      }));

      if (!taskRows.length && tasksApi) {
        try {
          const { data: tasksRes } = await ajax(Object.assign({}, tasksApi, { params: { positionId: String(positionId) } }));
          if (tasksRes?.code === 0) {
            taskRows = (tasksRes.data?.pageData || []).map(task => ({
              id: null,
              taskId: task.id,
              title: task.title || '',
              activityGroup: task.activityGroup || '',
              current: 0,
              required: task.importanceFuture ?? task.importanceNow ?? 0,
              status: 'gap',
              confidence: 'medium'
            }));
          }
        } catch (e) {
          // ignore, fall through to empty check
        }
      }

      if (!taskRows.length) {
        message.warning(formatMessage({ id: 'talentProfile.editFutureTasksEmpty' }));
        return;
      }

      formModal({
        title: formatMessage({ id: 'talentProfile.editFutureTasks' }),
        size: 'small',
        formProps: {
          data: { tasks: taskRows },
          onSubmit: async formData => {
            const payloadRows = (formData.tasks || [])
              .map((item, index) => ({
                taskId: item.taskId || taskRows[index]?.taskId,
                current: item.current,
                required: item.required,
                status: item.status,
                confidence: item.confidence
              }))
              .filter(item => item.taskId);
            const { data: resData } = await ajax(
              Object.assign({}, replaceApi, {
                data: {
                  positionId: String(positionId),
                  employeeId: String(employeeId),
                  rows: payloadRows
                }
              })
            );
            if (resData.code !== 0) {
              throw new Error(resData.msg || formatMessage({ id: 'talentProfile.editFutureTasksFailed' }));
            }
            message.success(formatMessage({ id: 'talentProfile.editFutureTasksSuccess' }));
            setReloadKey(key => key + 1);
          }
        },
        children: <TaskReadinessFormInner itemCount={taskRows.length} />
      });
    };

    const canEditFutureTasks = !readOnly && !hasDraftSkills && positionId && employeeId && !String(employeeId).startsWith('draft-');
    const canEditReadiness = !readOnly && (typeof onSaveAnalysis === 'function' || (positionId && employeeId && !String(employeeId).startsWith('draft-')));

    const handleSaveTaskEvidence = async ({ items, confidence } = {}, task) => {
      if (!task) {
        return;
      }
      const nextConfidence = normalizeConfidence(confidence);
      const nextEvidence = (items || [])
        .map(item => ({
          sourceType: item.sourceType || 'profile',
          title: item.title || '',
          summary: String(item.summary || '').trim()
        }))
        .filter(item => item.summary);
      const useLocalSave = typeof onSaveAnalysis === 'function';
      const matchTitle = String(task.title || '')
        .trim()
        .toLowerCase();
      const nextSkills = (effectiveAnalysis?.skills || analysis?.skills || []).map(item => {
        if (!item || typeof item !== 'object') {
          return item;
        }
        const title = String(item.title || item.name || '')
          .trim()
          .toLowerCase();
        if (title && title === matchTitle) {
          return Object.assign({}, item, {
            confidence: nextConfidence || item.confidence || null,
            evidence: nextEvidence.length ? nextEvidence : item.evidence || ''
          });
        }
        return item;
      });
      const hasMatch = nextSkills.some(item => {
        const title = String(item?.title || item?.name || '')
          .trim()
          .toLowerCase();
        return title && title === matchTitle;
      });
      if (!hasMatch && matchTitle) {
        nextSkills.push({
          id: task.id || null,
          taskId: task.taskId || null,
          name: task.title,
          title: task.title,
          activityGroup: task.activityGroup || '',
          current: task.current ?? 0,
          required: task.required ?? 0,
          status: task.status,
          confidence: nextConfidence,
          evidence: nextEvidence.length ? nextEvidence : task.evidence || ''
        });
      }

      if (useLocalSave) {
        await onSaveAnalysis(
          Object.assign({}, effectiveAnalysis || analysis || {}, {
            readiness,
            summary,
            metrics,
            priorityGaps,
            skills: nextSkills,
            developmentPlan: effectiveAnalysis?.developmentPlan || analysis?.developmentPlan || null
          })
        );
        message.success(formatMessage({ id: 'talentProfile.editEvidenceSuccess' }));
        return;
      }

      const saveApi = apis?.talentSaas?.tenant?.position?.skillAnalysisSave;
      if (!saveApi || !positionId || !employeeId || String(employeeId).startsWith('draft-')) {
        throw new Error(formatMessage({ id: 'talentProfile.editEvidenceFailed' }));
      }
      const { data: resData } = await ajax(
        Object.assign({}, saveApi, {
          data: {
            positionId: String(positionId),
            employeeId: String(employeeId),
            readiness,
            summary,
            metrics,
            priorityGaps,
            skills: nextSkills,
            developmentPlan: effectiveAnalysis?.developmentPlan || analysis?.developmentPlan || null
          }
        })
      );
      if (resData.code !== 0) {
        throw new Error(resData.msg || formatMessage({ id: 'talentProfile.editEvidenceFailed' }));
      }
      message.success(formatMessage({ id: 'talentProfile.editEvidenceSuccess' }));
      setReloadKey(key => key + 1);
    };

    const readinessEditButton = canEditReadiness ? <Button type="text" className={style['edit-btn']} icon={<MdOutlineEdit />} onClick={openEditReadiness} aria-label={formatMessage({ id: 'talentProfile.editReadiness' })} /> : null;
    const priorityGapsEditButton = canEditReadiness ? <Button type="text" className={style['edit-btn']} icon={<MdOutlineEdit />} onClick={openEditPriorityGaps} aria-label={formatMessage({ id: 'talentProfile.editPriorityGaps' })} /> : null;

    return (
      <div className={style['readiness-root']}>
        {error ? <Typography.Text type="danger">{error}</Typography.Text> : null}
        <div className={style['readiness-top']}>
          <CapabilityStatusCard
            name={displayName}
            readiness={readiness}
            summary={summary}
            metrics={displayMetrics}
            themeColor={themeColor}
            extra={readinessEditButton}
            activeMetric={METRIC_STATUS_GROUPS[statusFilter] ? statusFilter : null}
            onMetricClick={(displayRows || []).length ? key => setStatusFilter(prev => (prev === key ? 'all' : key)) : undefined}
          />

          <Card
            className={style['gaps-card']}
            theme="inset"
            hover={false}
            title={
              <span className={style['gaps-title']}>
                <span>{formatMessage({ id: 'talentProfile.priorityGaps' })}</span>
                <span className={style['gaps-badge']}>{formatMessage({ id: 'talentProfile.topGaps' }, { count: Math.min(3, priorityGaps.length || 3) })}</span>
              </span>
            }
            extra={priorityGapsEditButton}
          >
            {priorityGaps.length === 0 ? (
              <Empty description={formatMessage({ id: 'talentProfile.noGaps' })} />
            ) : (
              <Flex vertical gap={10}>
                {priorityGaps.slice(0, 3).map((gap, index) => {
                  const hasScore = gap.current != null && gap.required != null;
                  return (
                    <div key={`${gap.rank}-${gap.title}-${index}`} className={style['gap-item']}>
                      <div className={style['gap-rank']}>{padRank(gap.rank || index + 1)}</div>
                      <div className={style['gap-body']}>
                        <div className={style['gap-title-row']}>
                          <div className={style['gap-title']}>{gap.title}</div>
                          {hasScore ? <div className={style['gap-score']}>{formatMessage({ id: 'talentProfile.gapScore' }, { current: gap.current, required: gap.required })}</div> : null}
                        </div>
                        {gap.description ? <div className={style['gap-desc']}>{gap.description}</div> : null}
                      </div>
                    </div>
                  );
                })}
              </Flex>
            )}
          </Card>
        </div>

        <KeySkillChanges
          gaps={keySkillGaps}
          extra={
            canEditReadiness ? (
              <Button type="text" className={style['edit-btn']} icon={<MdOutlineEdit />} onClick={openEditKeySkillGaps}>
                {formatMessage({ id: 'talentProfile.editKeySkillChanges' })}
              </Button>
            ) : null
          }
        />

        <Card
          className={classnames(style['future-task-card'], !(displayRows || []).length && style['print-section-empty'])}
          hover={false}
          padding={0}
          title={
            <span className={style['future-task-title']}>
              <span className={style['section-title']}>
                <span className={style['section-icon']}>
                  <img src={iconClipboard} alt="" />
                </span>
                {formatMessage({ id: 'talentProfile.futureTaskReadiness' })}
              </span>
              {(displayRows || []).length ? (
                <div className={style['status-filters']}>
                  {[{ key: 'all', label: formatMessage({ id: 'talentProfile.statusFilterAll' }), count: (displayRows || []).length }]
                    .concat(
                      STATUS_FILTER_KEYS.map(key => ({
                        key,
                        label: formatMessage({ id: STATUS_FILTER_META[key].labelKey }),
                        count: statusCounts[key],
                        tone: STATUS_FILTER_META[key].tone
                      }))
                    )
                    .map(item => {
                      const selected = item.key === 'all' ? statusFilter === 'all' : statusFilter !== 'all' && resolveFilterStatuses(statusFilter).includes(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          className={classnames(style['status-filter'], item.tone && style[item.tone], selected && style['status-filter-selected'], item.key === 'all' && selected && style['status-filter-all-selected'])}
                          onClick={() => setStatusFilter(item.key)}
                        >
                          <span>{item.label}</span>
                          <span className={style['status-filter-count']}>{item.count}</span>
                        </button>
                      );
                    })}
                </div>
              ) : null}
            </span>
          }
          extra={
            canEditFutureTasks ? (
              <Button type="text" className={style['edit-btn']} icon={<MdOutlineEdit />} onClick={openEditFutureTasks}>
                {formatMessage({ id: 'talentProfile.editFutureTasks' })}
              </Button>
            ) : null
          }
        >
          {(displayRows || []).length === 0 ? (
            <Empty description={formatMessage({ id: 'talentProfile.readinessEmpty' })} />
          ) : (
            <div className={style['future-task-body']}>
              <div className={style['future-task-main']}>
                <ActivityTaskTable
                  maxBodyHeight={PINNED_SCROLL_MAX_HEIGHT}
                  groups={groups}
                  empty={<Empty description={formatMessage({ id: 'talentProfile.statusFilterEmpty' })} />}
                  columns={[
                    <span>
                      {formatMessage({ id: 'talentProfile.colActivity' })}
                      {' / '}
                      {formatMessage({ id: 'talentProfile.colTask' })}
                    </span>,
                    <Tooltip styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line' }}>{formatMessage({ id: 'talentProfile.statusTip' })}</div>}>
                      <span className={style['head-tip']}>{formatMessage({ id: 'talentProfile.status' })}</span>
                    </Tooltip>,
                    <Tooltip styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line', textAlign: 'justify' }}>{formatMessage({ id: 'talentProfile.aiLevelColumnTip' })}</div>}>
                      <span className={style['head-tip']}>{formatMessage({ id: 'talentProfile.currentVsRequiredScale' })}</span>
                    </Tooltip>,
                    <Tooltip styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line' }}>{formatMessage({ id: 'talentProfile.confidenceTip' })}</div>}>
                      <span className={style['head-tip']}>{formatMessage({ id: 'talentProfile.confidence' })}</span>
                    </Tooltip>
                  ]}
                  expanded={expanded}
                  onToggle={toggleGroup}
                  selectedId={selectedTask?.id}
                  onSelect={item => setSelectedId(item.id)}
                  onHover={item => {
                    if (item?.id && item.id !== selectedId) {
                      setSelectedId(item.id);
                    }
                  }}
                  renderPrimary={item => item.title}
                  renderSecondary={item => {
                    const status = resolveStatus(item);
                    const meta = STATUS_META[status] || STATUS_META.gap;
                    return <span className={classnames(style['status-pill'], style[meta.tone])}>{formatMessage({ id: meta.labelKey })}</span>;
                  }}
                  renderMetric={item => {
                    const unknown = resolveStatus(item) === 'unknown';
                    const tip = renderAiLevelTip(item, unknown);
                    const cell = (
                      <div className={style['task-progress-cell']}>
                        <SkillProgress current={item.current} required={item.required} unknown={unknown} />
                        <span className={style['skill-score']}>{unknown ? (item.required ?? 0) : formatMessage({ id: 'talentProfile.scoreSlash' }, { current: item.current ?? 0, required: item.required ?? 0 })}</span>
                      </div>
                    );
                    return tip ? (
                      <Tooltip styles={{ root: { maxWidth: 440 } }} title={<div style={{ whiteSpace: 'pre-line', textAlign: 'justify' }}>{tip}</div>}>
                        {cell}
                      </Tooltip>
                    ) : (
                      cell
                    );
                  }}
                  renderTrailing={item => {
                    const confidence = normalizeConfidence(item.confidence);
                    if (!confidence) {
                      return '—';
                    }
                    return formatMessage({ id: CONFIDENCE_KEYS[confidence] || CONFIDENCE_KEYS.medium });
                  }}
                  footer={
                    <div className={style.legend}>
                      <span className={style['legend-item']}>
                        <span className={style['legend-fill']} />
                        {formatMessage({ id: 'talentProfile.legendCurrent' })}
                      </span>
                      <span className={style['legend-item']}>
                        <span className={style['legend-mark']} />
                        {formatMessage({ id: 'talentProfile.legendRequired' })}
                      </span>
                      <span className={style['legend-item']}>
                        <span className={style['legend-gap']} />
                        {formatMessage({ id: 'talentProfile.legendGap' })}
                      </span>
                    </div>
                  }
                />
              </div>
              <div className={style['future-task-evidence']}>
                <div className={style['future-task-evidence-screen']}>
                  <ProfileEvidence
                    apis={apisProp}
                    employeeId={employeeId}
                    positionId={positionId}
                    variant="task"
                    selectedTask={selectedTask}
                    readOnly={readOnly}
                    showLooksWrong={showLooksWrong}
                    onSaveTaskEvidence={!readOnly ? handleSaveTaskEvidence : undefined}
                  />
                </div>
                {printTasks.length ? (
                  <div className={style['future-task-evidence-print']}>
                    <div className={style['print-subsection-title']}>{formatMessage({ id: 'talentProfile.evidenceUsed' })}</div>
                    <Flex vertical gap={16}>
                      {printTasks.map(task => (
                        <div key={task.id} className={style['print-evidence-block']}>
                          <ProfileEvidence apis={apisProp} employeeId={employeeId} positionId={positionId} variant="task" selectedTask={task} readOnly showLooksWrong={false} />
                        </div>
                      ))}
                    </Flex>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </Card>
      </div>
    );
  })
);

export default ProfileReadiness;
