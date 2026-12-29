import { useCallback } from 'react';
import message from '../../../commons/appMessage';

/**
 * 仅走 Readiness 流程接口：统一取 data，业务错误抛出。
 * extra：平台 Admin 入口需要带上 tenantId（租户身份由请求参数决定，而非登录的租户用户）。
 */
export const useReadinessCall = (ajax, extra) =>
  useCallback(
    async (api, data) => {
      const payload = Object.assign({}, extra || {}, data || {});
      const { data: res } = await ajax(Object.assign({}, api, api.method === 'GET' ? { params: payload } : { data: payload }));
      if (res.code !== 0) {
        // 部分入口（如 webhook/网关包装）不会走 preset toast，这里主动提示业务文案
        const msg = res.msg || 'Request failed';
        message.error(msg);
        throw Object.assign(new Error(msg), { handled: true });
      }
      return res.data;
    },
    // extra 为对象，按 tenantId 稳定依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ajax, extra?.tenantId]
  );

export const notifyError = e => {
  if (!e?.handled) {
    message.error(e?.message || 'Request failed');
  }
};

/** 答卷阶段不能推进原因 → 文案（服务端 answersBlockers.code） */
export const formatAnswersBlockers = (t, blockers) => {
  if (!Array.isArray(blockers) || !blockers.length) {
    return '';
  }
  return blockers
    .map(item => {
      if (item.code === 'no_answers') {
        return t('answersBlocker.no_answers');
      }
      if (item.code === 'missing_video') {
        return t('answersBlocker.missing_video', { missing: item.missing, expected: item.expected });
      }
      if (item.code === 'asr_pending') {
        return t('answersBlocker.asr_pending', { count: item.count });
      }
      if (item.code === 'asr_failed') {
        return t('answersBlocker.asr_failed', { count: item.count });
      }
      return t('answersBlocker.incomplete');
    })
    .filter(Boolean)
    .join('；');
};

/** 人工阶段 → 问卷类型 */
export const STAGE_KIND = {
  manager_confirm: 'manager',
  manager_send: 'manager',
  manager_answers: 'manager',
  staff_confirm: 'staff',
  staff_send: 'staff',
  answers: 'staff',
  reassess_confirm: 'reassess',
  reassess_send: 'reassess',
  reassess_answers: 'reassess'
};

/** 同时是 antd Tag color 与 TablePage `status` 列（Badge）的 type */
export const STATUS_COLOR = {
  running: 'processing',
  blocked: 'warning',
  failed: 'error',
  done: 'success',
  canceled: 'default',
  pending: 'default',
  succeeded: 'success',
  superseded: 'default'
};

/** 待回答（已发送 / 发送失败）的邀请已过有效期：重发前需重新设置有效期 */
export const inviteExpired = invite => ['sent', 'failed'].includes(invite?.status) && !!invite.expiresAt && new Date(invite.expiresAt).getTime() <= Date.now();

/** 流程语言的展示名 */
export const LANGUAGE_LABEL = { 'zh-CN': '中文', 'en-US': 'English' };

export const languageDisplay = code => LANGUAGE_LABEL[code] || code || '-';

/** 取流程语言作邮件/页面默认值；非法或缺省回退 zh-CN */
export const flowLanguage = (...values) => {
  for (const value of values) {
    if (value === 'zh-CN' || value === 'en-US') {
      return value;
    }
    if (Array.isArray(value)) {
      const hit = value.find(item => item === 'zh-CN' || item === 'en-US');
      if (hit) {
        return hit;
      }
    }
  }
  return 'zh-CN';
};

/** 按问卷 kind 取创建时保存的问卷语言；缺省回退 language / reportLanguage */
export const questionnaireLanguage = (run, kind) => {
  if (!run) {
    return 'zh-CN';
  }
  if (kind === 'manager') {
    return flowLanguage(run.managerQuestionnaireLanguage, run.language, run.reportLanguage);
  }
  if (kind === 'staff' || kind === 'reassess') {
    return flowLanguage(run.employeeQuestionnaireLanguage, run.language, run.reportLanguage);
  }
  return flowLanguage(run.reportLanguage, run.language);
};

/**
 * 详情/卡片 meta：经理问卷、员工问卷（开启时）、报告语言文案片段。
 * t 为 tenantAdmin.readiness.* formatMessage 包装。
 */
export const runLanguageMetaParts = (run, t) => {
  const parts = [t('langMetaManager', { lang: languageDisplay(questionnaireLanguage(run, 'manager')) })];
  if (run?.hasStaffQuestionnaire !== false) {
    parts.push(t('langMetaEmployee', { lang: languageDisplay(questionnaireLanguage(run, 'staff')) }));
  }
  parts.push(t('langMetaReport', { lang: languageDisplay(questionnaireLanguage(run)) }));
  return parts;
};

/** 列表阶段筛选：与 Role 主流程 stage 一致 */
export const ROLE_STAGE_FILTER_OPTIONS = [
  'draft',
  'manager_questionnaire',
  'manager_confirm',
  'manager_publish',
  'manager_send',
  'manager_answers',
  'manager_claims',
  'revise',
  'staff_questionnaire',
  'staff_confirm',
  'staff_publish',
  'staff_send',
  'await_persons',
  'recall',
  'skills',
  'forecast',
  'person_reports',
  'role_report',
  'role_apply',
  'role_publish',
  'role_similarity',
  'done'
];

export const stageIndexOf = (list, key) => list.findIndex(item => item.key === key);
