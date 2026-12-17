import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { App, Button, Dropdown, Empty, Flex, Popover, Spin, Tooltip, Upload } from 'antd';
import { DownOutlined, DownloadOutlined, FileTextOutlined, InboxOutlined, MailOutlined, PhoneOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { Page } from '@kne/system-layout';
import dayjs from 'dayjs';
import get from 'lodash/get';
import withLocale from './withLocale';
import { StatusTag } from './common';
import { BIZ_UNIT_FILTER, filterValueOf, formatDate, getProjectStatus, localPage, MANUAL_ROLES, ROLE_MESSAGE_ID } from './constants';
import { createEmployeeOrgApi, employeeIdFromSelectValue, selectValueFromEmployeeId } from './employeeOrgSelect';
import { defaultInviteExpires, disableInviteExpiresDate, isInviteExpiresInvalid } from './inviteExpires';
import { useApiAction } from './useApiAction';
import { TENANT_ROUTE, tenantHref } from '../TenantAdmin/tenantRoutes';
import PageSpin from '../../commons/PageSpin';
import style from './style.module.scss';

/** 组织成员 / 评估邀请 → 雇员 id（employeeNo 或邮箱/手机匹配） */
const employeeIdOfPerson = (person, employees = []) => {
  if (!person) return undefined;
  if (person.employeeNo != null && person.employeeNo !== '') {
    return String(person.employeeNo);
  }
  const email = person.email ? String(person.email).toLowerCase() : '';
  if (email) {
    const byEmail = employees.find(item => item.email && String(item.email).toLowerCase() === email);
    if (byEmail) return byEmail.id;
  }
  const phone = person.phone ? String(person.phone) : '';
  if (phone) {
    const byPhone = employees.find(item => item.phone && String(item.phone) === phone);
    if (byPhone) return byPhone.id;
  }
  return undefined;
};

/** 项目开启权重的评估角色 */
const activeRolesOf = project => MANUAL_ROLES.filter(role => Number(get(project, `setting.manualRoleWeight.${role}`)) > 0);

/** 一次提交当前参与人全部评估角色（缺任一角色则服务端会整单失败） */
const evaluatorsPayloadForMember = (member, roleValues, employees, activeRoles) => {
  const participantId = employeeIdOfPerson(member, employees);
  if (!participantId) return { error: 'participant' };
  const roles = {};
  for (const role of activeRoles) {
    const id = employeeIdFromSelectValue(roleValues[role]);
    if (!id) return { error: 'incomplete', role };
    if (String(id) === String(participantId)) return { error: 'self', role };
    roles[role] = id;
  }
  return { employeeId: participantId, evaluators: { [participantId]: roles } };
};

/** 未结束：无结束时间，或当前时间未超过项目结束日（含当天） */
export const isProjectNotEnded = project => !project?.endTime || !dayjs().isAfter(dayjs(project.endTime).endOf('day'));

/** projectOrg 树节点 parentId 多为 org:{id}，筛选项 value 用 organizationId */
const orgParentIdOf = parentId => {
  if (parentId == null || parentId === '') return null;
  const raw = String(parentId).replace(/^org:/, '');
  return raw || null;
};

const buildDeptTreeOptions = pageData => {
  const orgs = (pageData || []).filter(item => item.nodeType === 'org');
  const idSet = new Set(orgs.map(item => String(item.organizationId)));
  return orgs
    .map(item => {
      const id = String(item.organizationId);
      let parentId = orgParentIdOf(item.parentId);
      if (parentId && !idSet.has(parentId)) parentId = null;
      if (parentId === id) parentId = null;
      return { id, name: item.name, parentId };
    })
    .filter((item, index, arr) => arr.findIndex(x => x.id === item.id) === index);
};

const collectOrgSubtreeIds = (orgs, rootId) => {
  const childrenByParent = new Map();
  (orgs || []).forEach(org => {
    const parentKey = org.parentId == null ? null : String(org.parentId);
    if (!childrenByParent.has(parentKey)) childrenByParent.set(parentKey, []);
    childrenByParent.get(parentKey).push(String(org.id));
  });
  const ids = new Set([String(rootId)]);
  const stack = [String(rootId)];
  while (stack.length) {
    const current = stack.pop();
    (childrenByParent.get(current) || []).forEach(childId => {
      if (!ids.has(childId)) {
        ids.add(childId);
        stack.push(childId);
      }
    });
  }
  return ids;
};

/** SelectTreeFilterItem 值为 {id,name}；SuperSelect 多为 {value,label} */
const filterIdOf = value => {
  if (value == null || value === '') return undefined;
  if (typeof value !== 'object') return value;
  return value.value ?? value.id;
};

const projectPerformanceEnabled = project => project?.setting?.enablePerformance !== false;

const readFileAsBase64 = file =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('read file failed'));
    reader.readAsDataURL(file);
  });

const downloadBase64 = (contentBase64, filename) => {
  const link = document.createElement('a');
  link.href = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${contentBase64}`;
  link.download = filename || 'performance-template.xlsx';
  link.click();
};

const SUBMITTED = ['completed', 'ended', 'check'];

const memberStatus = member => {
  if (!member.invite) return 'notInvited';
  return SUBMITTED.includes(get(member, 'clientUser.status')) ? 'memberSubmitted' : 'notSubmitted';
};

const STATUS_TONE = { memberSubmitted: 'success', notSubmitted: 'draft', notInvited: 'draft' };

const initialsOf = name => {
  const text = String(name || '').trim();
  if (!text) return '—';
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return text.slice(0, 2).toUpperCase();
};

/** 参与人姓名 hover 人物卡片 */
const ParticipantHoverCard = ({ item, children }) => {
  const subtitle = [item.departmentName, item.positionName || item.position].filter(Boolean).join(' · ');
  const content = (
    <div className={style['person-card']}>
      <Flex gap={12} align="center">
        <span className={style['person-card-avatar']}>{initialsOf(item.name)}</span>
        <div style={{ minWidth: 0 }}>
          <div className={style['person-card-name']}>{item.name || '-'}</div>
          {subtitle ? (
            <div className={style['person-card-sub']} title={subtitle}>
              {subtitle}
            </div>
          ) : null}
        </div>
      </Flex>
      <div className={style['person-card-rows']}>
        <div className={style['person-card-row']}>
          <MailOutlined />
          <span>{item.email || '-'}</span>
        </div>
        <div className={style['person-card-row']}>
          <PhoneOutlined />
          <span>{item.phone || '-'}</span>
        </div>
      </div>
    </div>
  );
  return (
    <Popover trigger="hover" placement="rightTop" mouseEnterDelay={0.25} content={content}>
      {children}
    </Popover>
  );
};

const PerformanceUploadModal = createWithRemoteLoader({
  modules: ['components-core:Modal', 'components-core:Global@usePreset', 'components-core:TablePage@Table']
})(({ remoteModules, project, onCancel, onOk }) => {
  const [Modal, usePreset, Table] = remoteModules;
  const { apis, ajax } = usePreset();
  const { formatMessage, locale } = useIntl();
  const { message } = App.useApp();
  const [filePayload, setFilePayload] = useState(null);
  const [fileName, setFileName] = useState();
  const [previewRows, setPreviewRows] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const scoreScale = String(Number(project?.setting?.scoreScale) === 5 ? 5 : 100);
  const api = apis.talentSaas.tenant.talentReview;

  const previewColumns = useMemo(
    () => [
      { name: 'employeeNo', title: formatMessage({ id: 'performanceColEmployeeNo' }), width: 120 },
      { name: 'name', title: formatMessage({ id: 'performanceColName' }), width: 100, fixed: 'left' },
      { name: 'department', title: formatMessage({ id: 'performanceColDepartment' }) },
      { name: 'position', title: formatMessage({ id: 'performanceColPosition' }), width: 120, getValueOf: item => item.position || '-' },
      { name: 'tenure', title: formatMessage({ id: 'performanceColTenure' }), width: 80, getValueOf: item => item.tenure || '-' },
      { name: 'q1', title: formatMessage({ id: 'performanceColQ1' }), width: 64, getValueOf: item => (item.periodScores?.q1 == null ? '-' : item.periodScores.q1) },
      { name: 'q2', title: formatMessage({ id: 'performanceColQ2' }), width: 64, getValueOf: item => (item.periodScores?.q2 == null ? '-' : item.periodScores.q2) },
      { name: 'q3', title: formatMessage({ id: 'performanceColQ3' }), width: 64, getValueOf: item => (item.periodScores?.q3 == null ? '-' : item.periodScores.q3) },
      { name: 'q4', title: formatMessage({ id: 'performanceColQ4' }), width: 64, getValueOf: item => (item.periodScores?.q4 == null ? '-' : item.periodScores.q4) },
      { name: 'totalScore', title: formatMessage({ id: 'performanceColTotalScore' }), width: 96, fixed: 'right' }
    ],
    [formatMessage]
  );

  const previewData = useMemo(
    () => previewRows.map((row, index) => Object.assign({}, row, { id: `${row.employeeNo}-${row.rowNumber || index}` })),
    [previewRows]
  );

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      const { data: resData } = await ajax(
        Object.assign({}, api.exportPerformanceTemplate, {
          params: { id: String(project.id), scoreScale, locale }
        })
      );
      if (resData.code !== 0) {
        throw new Error(resData.msg || formatMessage({ id: 'performanceTemplateFailed' }));
      }
      downloadBase64(resData.data.contentBase64, resData.data.filename);
    } catch (e) {
      message.error(e.message || formatMessage({ id: 'performanceTemplateFailed' }));
    } finally {
      setDownloading(false);
    }
  };

  const beforeUpload = file => {
    setPreviewLoading(true);
    (async () => {
      try {
        const contentBase64 = await readFileAsBase64(file);
        const nextFile = { contentBase64, filename: file.name };
        const { data: resData } = await ajax(
          Object.assign({}, api.performanceUploadPreview, {
            data: { id: String(project.id), file: nextFile, scoreScale }
          })
        );
        if (resData.code !== 0) {
          throw new Error(resData.msg || formatMessage({ id: 'performancePreviewFailed' }));
        }
        setFilePayload(nextFile);
        setFileName(file.name);
        setPreviewRows(resData.data?.rows || []);
        message.success(formatMessage({ id: 'performanceFileSelected' }, { name: file.name }));
      } catch (e) {
        setFilePayload(null);
        setFileName(undefined);
        setPreviewRows([]);
        message.error(e.message || formatMessage({ id: 'performancePreviewFailed' }));
      } finally {
        setPreviewLoading(false);
      }
    })();
    return false;
  };

  return (
    <Modal
      open
      title={formatMessage({ id: 'uploadPerformance' })}
      size="large"
      confirmText={formatMessage({ id: 'save' })}
      cancelText={formatMessage({ id: 'cancel' })}
      onClose={onCancel}
      onConfirm={async () => {
        if (!filePayload) {
          message.error(formatMessage({ id: 'performanceFileRequired' }));
          return false;
        }
        setSubmitting(true);
        try {
          const ok = await onOk({ file: filePayload, scoreScale });
          return ok === false ? false : undefined;
        } finally {
          setSubmitting(false);
        }
      }}
    >
      <Flex vertical gap={12}>
        <Flex justify="flex-end">
          <Button type="link" size="small" icon={<DownloadOutlined />} loading={downloading} onClick={downloadTemplate}>
            {formatMessage({ id: 'downloadTemplate' })}
          </Button>
        </Flex>
        <div className={style['performance-upload']}>
          <Upload.Dragger
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            maxCount={1}
            showUploadList={false}
            beforeUpload={beforeUpload}
            customRequest={() => {}}
            disabled={previewLoading || submitting}
            openFileDialogOnClick
          >
            <p className="ant-upload-drag-icon">{previewLoading ? <Spin /> : <InboxOutlined />}</p>
            <p className="ant-upload-text">{formatMessage({ id: 'performanceUploadText' })}</p>
            <p className="ant-upload-hint">
              {fileName ? formatMessage({ id: 'performanceFileReadyImmediate' }, { name: fileName }) : formatMessage({ id: 'performanceUploadImmediateTip' })}
            </p>
          </Upload.Dragger>
        </div>
        {previewRows.length > 0 ? (
          <div className={style['performance-preview']}>
            <div className={style['section-title']}>{formatMessage({ id: 'performancePreviewTitle' }, { count: previewRows.length })}</div>
            <Table
              name="talent-review-performance-preview"
              rowKey="id"
              size="small"
              controllerOpen={false}
              dataSource={previewData}
              columns={previewColumns}
              pagination={previewRows.length > 10 ? { pageSize: 10 } : false}
              scroll={{ x: 900 }}
            />
          </div>
        ) : null}
      </Flex>
    </Modal>
  );
});

const EditPerformanceModal = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules, member, project, onCancel, onOk }) => {
  const [FormInfo] = remoteModules;
  const { FormModal, fields } = FormInfo;
  const { Input, InputNumber } = fields;
  const { formatMessage } = useIntl();
  const scoreScale = String(Number(project?.setting?.scoreScale) === 5 ? 5 : 100);
  const max = scoreScale === '5' ? 5 : 100;
  const min = scoreScale === '5' ? 1 : 0;
  return (
    <FormModal
      open
      title={formatMessage({ id: member.performance?.totalScore == null ? 'fillPerformance' : 'performanceEdit' })}
      saveText={formatMessage({ id: 'save' })}
      cancelText={formatMessage({ id: 'cancel' })}
      onClose={onCancel}
      formProps={{
        data: {
          name: member.name,
          totalScore: member.performance?.totalScore ?? undefined
        },
        onSubmit: values => onOk({ totalScore: values.totalScore, scoreScale })
      }}
    >
      <FormInfo
        column={1}
        list={[
          <Input name="name" label={formatMessage({ id: 'name' })} disabled block />,
          <InputNumber
            name="totalScore"
            label={formatMessage({ id: 'performanceScore' })}
            rule="REQ"
            min={min}
            max={max}
            precision={2}
            description={formatMessage({ id: 'performanceScoreScaleHint' }, { scale: scoreScale })}
            block
          />
        ]}
      />
    </FormModal>
  );
});

const ResendModal = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules, member, members, project, onCancel, onOk }) => {
  const [FormInfo] = remoteModules;
  const { FormModal, fields } = FormInfo;
  const { Input, DatePicker } = fields;
  const { formatMessage } = useIntl();
  const { message } = App.useApp();
  const expiresValue = defaultInviteExpires(project?.endTime);
  const batchMembers = Array.isArray(members) && members.length ? members : member ? [member] : [];
  const isBatch = batchMembers.length > 1;
  const first = batchMembers[0] || {};
  return (
    <FormModal
      open
      title={isBatch ? formatMessage({ id: 'batchResendInvitation' }, { count: batchMembers.length }) : formatMessage({ id: 'resendInvitation' })}
      saveText={formatMessage({ id: 'invite' })}
      cancelText={formatMessage({ id: 'cancel' })}
      onClose={onCancel}
      formProps={{
        data: {
          name: isBatch ? formatMessage({ id: 'batchResendMembers' }, { count: batchMembers.length }) : first.name,
          email: isBatch ? '-' : first.email || '-',
          phone: isBatch ? '-' : first.phone || '-',
          expires: expiresValue ? dayjs(expiresValue) : undefined
        },
        onSubmit: values => {
          if (isInviteExpiresInvalid(values.expires, project)) {
            message.error(formatMessage({ id: 'expiresAfterEnd' }));
            return false;
          }
          return onOk(values);
        }
      }}
    >
      <FormInfo
        column={2}
        list={[
          <Input name="name" label={formatMessage({ id: isBatch ? 'batchResendTarget' : 'name' })} disabled block />,
          <Input name="email" label={formatMessage({ id: 'email' })} disabled />,
          <Input name="phone" label={formatMessage({ id: 'phone' })} disabled />,
          <DatePicker name="expires" label={formatMessage({ id: 'modelingDeadline' })} rule="REQ" disabledDate={date => disableInviteExpiresDate(date, project)} block />
        ]}
      />
    </FormModal>
  );
});

/** 为当前参与人一次配置全部评估角色 */
const ModifyEvaluatorModal = createWithRemoteLoader({
  modules: ['components-core:Modal', 'components-core:Global@usePreset', 'components-admin:Tenant@TenantUserSelect']
})(({ remoteModules, member, project, onCancel, onOk }) => {
  const [Modal, usePreset, TenantUserSelect] = remoteModules;
  const { apis } = usePreset();
  const { formatMessage } = useIntl();
  const { message } = App.useApp();
  const { data: source } = useFetch(apis.talentSaas.tenant.talentReview.orgSource);
  const employees = useMemo(() => source?.employees || [], [source?.employees]);
  const activeRoles = useMemo(() => activeRolesOf(project), [project]);
  const hasAnyInvite = activeRoles.some(role => !!get(member, `manualScore.invites.${role}`));

  const [values, setValues] = useState({});
  useEffect(() => {
    if (!source) return;
    const next = {};
    activeRoles.forEach(role => {
      const invite = get(member, `manualScore.invites.${role}`);
      const initialId = employeeIdOfPerson(invite, employees);
      if (initialId) {
        next[role] = selectValueFromEmployeeId(initialId, employees);
      } else if (invite) {
        next[role] = { id: invite.memberId || invite.id, name: invite.name };
      }
    });
    setValues(next);
  }, [source, member, employees, activeRoles]);

  const orgApi = useMemo(
    () =>
      createEmployeeOrgApi({
        orgs: source?.orgs,
        employees,
        ungroupedLabel: formatMessage({ id: 'ungrouped' })
      }),
    [source?.orgs, employees, formatMessage]
  );

  const selfEmployeeId = useMemo(() => {
    const fromMatch = employeeIdOfPerson(member, employees);
    if (fromMatch) return String(fromMatch);
    if (member?.employeeNo != null && member.employeeNo !== '') return String(member.employeeNo);
    return undefined;
  }, [member, employees]);

  const setRoleValue = (role, next) => {
    const nextId = employeeIdFromSelectValue(next);
    if (selfEmployeeId && nextId != null && String(nextId) === selfEmployeeId) {
      message.error(formatMessage({ id: 'evaluatorCannotBeSelf' }));
      return;
    }
    setValues(current => Object.assign({}, current, { [role]: next }));
  };

  const titleId = hasAnyInvite ? 'modifyEvaluator' : 'selectEvaluators';
  if (!source) {
    return (
      <Modal open title={formatMessage({ id: titleId })} onClose={onCancel} footer={null}>
        <PageSpin padding={40} />
      </Modal>
    );
  }

  return (
    <Modal
      open
      title={formatMessage({ id: titleId })}
      confirmText={formatMessage({ id: 'save' })}
      cancelText={formatMessage({ id: 'cancel' })}
      onClose={onCancel}
      onConfirm={() => {
        const payload = evaluatorsPayloadForMember(member, values, employees, activeRoles);
        if (payload.error === 'self') {
          message.error(formatMessage({ id: 'evaluatorCannotBeSelf' }));
          return false;
        }
        if (payload.error) {
          message.error(formatMessage({ id: 'fillAllEvaluators' }));
          return false;
        }
        return onOk(payload);
      }}
    >
      <Flex vertical gap={16}>
        {activeRoles.map(role => (
          <div key={role}>
            <div style={{ marginBottom: 8 }}>{formatMessage({ id: ROLE_MESSAGE_ID[role] || role })}</div>
            <TenantUserSelect.Input.Field
              value={values[role]}
              onChange={next => setRoleValue(role, next)}
              single
              allowClear
              isPopup={false}
              placeholder={formatMessage({ id: 'selectFromOrgTree' })}
              orgApi={orgApi}
              userApi={apis.talentSaas.tenant.employee.selectPeople}
              disabledIds={selfEmployeeId ? [selfEmployeeId] : []}
              disabledLabel={() => formatMessage({ id: 'evaluatorCannotBeSelf' })}
            />
          </div>
        ))}
      </Flex>
    </Modal>
  );
});

const EvaluatorCell = ({ member, role, onResend, onModify, allowResend, canAssign }) => {
  const { formatMessage } = useIntl();
  const invite = get(member, `manualScore.invites.${role}`);
  if (!invite) {
    if (!canAssign) return <span className={style['muted']}>-</span>;
    return (
      <Button type="link" className="btn-no-padding" style={{ padding: 0, height: 'auto' }} onClick={() => onModify(member)}>
        {formatMessage({ id: 'selectEvaluator' })}
      </Button>
    );
  }
  const evaluated = !!get(member, `manualScore.scores.${role}`);
  const nameNode = (
    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 64 }} title={invite.name}>
      {invite.name}
    </span>
  );
  if (evaluated) {
    return (
      <Flex align="center" gap={6} className={style['evaluator-tag']}>
        {nameNode}
        <StatusTag tone="success">{formatMessage({ id: 'memberEvaluated' })}</StatusTag>
      </Flex>
    );
  }
  const items = [{ key: 'modify', label: formatMessage({ id: 'modifyEvaluator' }) }];
  if (allowResend) {
    items.push({ key: 'resend', label: formatMessage({ id: 'resendInvitation' }) });
  }
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items,
        onClick: ({ key }) => {
          if (key === 'modify') onModify(member);
          if (key === 'resend') onResend(member, role);
        }
      }}
    >
      <Flex align="center" gap={6} className={style['evaluator-tag']} style={{ cursor: 'pointer' }}>
        {nameNode}
        <StatusTag tone="draft">
          {formatMessage({ id: 'pending' })} <DownOutlined style={{ fontSize: 10 }} />
        </StatusTag>
      </Flex>
    </Dropdown>
  );
};

const MemberTable = ({ remoteModules, projects, usePreset, baseUrl, initialProjectId, fixedProject, embedded, canInvite, canViewPosition }) => {
  const [BizUnit, TablePageRender, Filter, Table] = remoteModules;
  const { SuperSelectFilterItem, SelectTreeFilterItem } = Filter.fields;
  const navigate = useNavigate();
  const { formatMessage } = useIntl();
  const { apis, ajax } = usePreset();
  const api = apis.talentSaas.tenant.talentReview;
  const [run] = useApiAction(usePreset);
  const { message, modal } = App.useApp();
  const [resending, setResending] = useState(null);
  const [modifyingEvaluator, setModifyingEvaluator] = useState(null);
  const [editingPerformance, setEditingPerformance] = useState(null);
  const [uploadingPerformance, setUploadingPerformance] = useState(false);
  const [listKey, setListKey] = useState(0);
  const [pageList, setPageList] = useState([]);
  const { selectedRows, getRowSelection } = Table.useSelectedRow({ rowKey: 'id' });
  const projectLabel = formatMessage({ id: 'reviewProject' });
  const optionOf = item => ({ value: String(item.id), label: item.name });
  const locked = !!fixedProject;
  const projectList = locked ? [fixedProject] : projects;
  const initialProject = locked ? fixedProject : projectList.find(item => String(item.id) === initialProjectId) || projectList[0];
  const [filterValue, setFilterValue] = useState(
    locked ? [] : [{ name: 'projectId', label: projectLabel, value: optionOf(initialProject) }]
  );
  const projectId = locked ? String(fixedProject.id) : filterValueOf(filterValue.find(item => item.name === 'projectId')?.value);
  const project = projectList.find(item => String(item.id) === projectId) || (locked ? fixedProject : undefined);
  const reload = () => setListKey(key => key + 1);
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;
  const [deptOptions, setDeptOptions] = useState([]);
  const [positionOptions, setPositionOptions] = useState([]);

  useEffect(() => {
    setFilterValue(prev => {
      if (!prev.some(item => item.name === 'department' || item.name === 'position')) return prev;
      return prev.filter(item => item.name !== 'department' && item.name !== 'position');
    });
  }, [projectId]);

  useEffect(() => {
    if (!projectId) {
      setDeptOptions([]);
      setPositionOptions([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const [{ data: resData }, { data: sourceRes }] = await Promise.all([
        ajax(Object.assign({}, api.projectOrg, { params: { id: String(projectId) } })),
        ajax(api.orgSource)
      ]);
      if (cancelled) return;
      if (resData.code !== 0) {
        setDeptOptions([]);
        setPositionOptions([]);
        return;
      }
      const pageData = resData.data?.pageData || [];
      setDeptOptions(buildDeptTreeOptions(pageData));
      const employeeById = new Map((sourceRes?.code === 0 ? sourceRes.data?.employees || [] : []).map(item => [String(item.id), item]));
      const posMap = new Map();
      pageData
        .filter(item => item.nodeType === 'member')
        .forEach(item => {
          const employee = employeeById.get(String(item.employeeNo));
          const positionId = employee?.positionId;
          const positionName = employee?.position || item.position || '';
          if (positionId != null && positionId !== '') {
            posMap.set(String(positionId), positionName || String(positionId));
          } else if (positionName) {
            posMap.set(`name:${positionName}`, positionName);
          }
        });
      setPositionOptions([...posMap.entries()].map(([value, label]) => ({ value, label })));
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, ajax, api.projectOrg, api.orgSource]);

  const listApis = useMemo(
    () => ({
      list: {
        loader: async ({ params }) => {
          const targetId = locked ? projectIdRef.current : filterValueOf(params.filter?.projectId) || projectIdRef.current;
          const target = projectList.find(item => String(item.id) === String(targetId));
          if (!target) return { pageData: [], totalCount: 0 };
          const [{ data: resData }, { data: sourceRes }] = await Promise.all([
            ajax(Object.assign({}, api.projectOrg, { params: { id: String(target.id) } })),
            ajax(api.orgSource)
          ]);
          if (resData.code !== 0) throw new Error(resData.msg);
          const pageData = resData.data?.pageData || [];
          const deptTree = buildDeptTreeOptions(pageData);
          const orgNameById = new Map(deptTree.map(item => [item.id, item.name]));
          const employeeById = new Map((sourceRes?.code === 0 ? sourceRes.data?.employees || [] : []).map(item => [String(item.id), item]));
          // 只展示已邀请的盘点对象；评估人会经 batch-add 进组织但无 invite，不进本列表
          const members = pageData
            .filter(item => item.nodeType === 'member' && item.invite)
            .map(item => {
              const employee = employeeById.get(String(item.employeeNo));
              return Object.assign({}, item, {
                viewStatus: memberStatus(item),
                project: target,
                departmentName: orgNameById.get(String(item.organizationId)) || '',
                positionName: employee?.position || item.position || '',
                positionId: employee?.positionId || null
              });
            });
          return localPage(members, params, (item, filter, keyword) => {
            const status = filterValueOf(filter.status);
            if (status && item.viewStatus !== status) return false;
            const department = filterIdOf(filter.department);
            if (department) {
              const allowed = collectOrgSubtreeIds(deptTree, department);
              if (!allowed.has(String(item.organizationId))) return false;
            }
            const position = filterValueOf(filter.position);
            if (position) {
              if (String(position).startsWith('name:')) {
                if ((item.positionName || item.position || '') !== String(position).slice(5)) return false;
              } else if (String(item.positionId || '') !== String(position)) {
                return false;
              }
            }
            return (
              !keyword ||
              [item.name, item.employeeNo, item.email, item.departmentName, item.positionName, item.position]
                .filter(Boolean)
                .some(value => String(value).toLowerCase().includes(keyword))
            );
          });
        }
      }
    }),
    [projectList, ajax, api.projectOrg, api.orgSource, locked]
  );

  const openReport = member => navigate(`${baseUrl}/participants/report/${member.clientUser.id}`);

  const resendEvaluator = async (member, role) => {
    const result = await run(api.resendEvaluator, { memberId: String(member.memberId), role }, formatMessage({ id: 'resendSuccess' }));
    result && reload();
  };

  const projectNotStarted = !!(project && getProjectStatus(project) === 'notStarted');
  const roleColumn = role => ({
    name: role,
    title: formatMessage({ id: ROLE_MESSAGE_ID[role] || role }),
    type: 'other',
    width: 170,
    getValueOf: item => {
      const enableManual = !!get(item, 'project.setting.enableManualScore');
      if (!enableManual) return <span className={style['muted']}>-</span>;
      const roleWeight = Number(get(item, `project.setting.manualRoleWeight.${role}`)) || 0;
      return (
        <EvaluatorCell
          member={item}
          role={role}
          onResend={resendEvaluator}
          onModify={target => setModifyingEvaluator({ member: target })}
          allowResend={!projectNotStarted}
          canAssign={roleWeight > 0}
        />
      );
    }
  });

  const showPerformanceCol = !!(project && projectPerformanceEnabled(project));
  const getColumns = () => [
    {
      name: 'name',
      title: formatMessage({ id: 'participantCol' }),
      type: 'other',
      width: 220,
      getValueOf: item => {
        const contact = [item.email, item.phone].filter(Boolean).join(' · ');
        return (
          <Flex vertical gap={2} style={{ minWidth: 0 }}>
            <Flex align="center" gap={8}>
              <ParticipantHoverCard item={item}>
                <span className={style['person-name-trigger']}>{item.name}</span>
              </ParticipantHoverCard>
              {item.viewStatus === 'memberSubmitted' && item.clientUser?.id ? (
                <Tooltip title={formatMessage({ id: 'viewPersonalReport' })}>
                  <FileTextOutlined style={{ color: 'var(--primary-color)', cursor: 'pointer', flexShrink: 0 }} onClick={() => openReport(item)} />
                </Tooltip>
              ) : null}
            </Flex>
            {contact ? (
              <span className={style['muted']} style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={contact}>
                {contact}
              </span>
            ) : null}
          </Flex>
        );
      }
    },
    {
      name: 'department',
      title: formatMessage({ id: 'organizationDepartment' }),
      width: 160,
      ellipsis: true,
      getValueOf: item => item.departmentName || '-'
    },
    {
      name: 'position',
      title: formatMessage({ id: 'positionCol' }),
      type: 'other',
      width: 160,
      getValueOf: item => {
        const label = item.positionName || item.position;
        if (!label) return '-';
        if (!item.positionId || !canViewPosition) return label;
        return (
          <Button
            type="link"
            className="btn-no-padding"
            style={{ padding: 0, height: 'auto' }}
            onClick={() => {
              const tenantRoot = String(baseUrl || '').replace(/\/management\/talent-review\/?$/, '');
              navigate(tenantHref(tenantRoot, TENANT_ROUTE.general.positionDetail(item.positionId)));
            }}
          >
            {label}
          </Button>
        );
      }
    },
    ...(showPerformanceCol
      ? [
          {
            name: 'performance',
            title: formatMessage({ id: 'performance' }),
            type: 'other',
            width: 100,
            getValueOf: item => {
              const score = item.performance?.totalScore;
              if (score != null) return score;
              if (item.memberId) {
                return (
                  <Button type="link" className="btn-no-padding" style={{ padding: 0, height: 'auto' }} onClick={() => setEditingPerformance(item)}>
                    {formatMessage({ id: 'fillPerformance' })}
                  </Button>
                );
              }
              return '-';
            }
          }
        ]
      : []),
    { name: 'status', title: formatMessage({ id: 'status' }), type: 'other', width: 120, getValueOf: item => <StatusTag tone={STATUS_TONE[item.viewStatus]}>{formatMessage({ id: item.viewStatus })}</StatusTag> },
    ...MANUAL_ROLES.map(roleColumn)
  ];

  const statusFilter = {
    type: SuperSelectFilterItem,
    props: {
      name: 'status',
      label: formatMessage({ id: 'status' }),
      single: true,
      options: ['notSubmitted', 'memberSubmitted'].map(value => ({ value, label: formatMessage({ id: value }) }))
    }
  };
  const departmentFilter = {
    type: SelectTreeFilterItem,
    props: {
      name: 'department',
      label: formatMessage({ id: 'organizationDepartment' }),
      single: true,
      options: deptOptions,
      valueKey: 'id',
      labelKey: 'name'
    }
  };
  const positionFilter = {
    type: SuperSelectFilterItem,
    props: {
      name: 'position',
      label: formatMessage({ id: 'positionCol' }),
      single: true,
      options: positionOptions
    }
  };

  // 详情参与人 Tab（embedded）不展示工具栏添加；左侧参与人页才展示
  const showAddParticipant = !!(!embedded && canInvite && project && isProjectNotEnded(project));
  const showUploadPerformance = !!(project && projectPerformanceEnabled(project));
  const canDeleteParticipant = projectNotStarted;
  // 与单条一致：未开始可删；已开始且未提交可重邀
  const canBatchDelete = item => !!(canDeleteParticipant && item?.memberId);
  const canBatchResend = item => !!(!canDeleteParticipant && item?.memberId && item.viewStatus !== 'memberSubmitted');
  const toolbarButtons = [];
  if (showAddParticipant) {
    toolbarButtons.push({
      type: 'primary',
      children: formatMessage({ id: 'addParticipant' }),
      onClick: () => navigate(`${baseUrl}/projects/${project.id}/invite`)
    });
  }
  if (showUploadPerformance) {
    toolbarButtons.push({
      type: showAddParticipant ? 'default' : 'primary',
      children: formatMessage({ id: 'uploadPerformance' }),
      onClick: () => setUploadingPerformance(true)
    });
  }

  const batchActions = [];
  if (canDeleteParticipant) {
    batchActions.push({
      key: 'batch-delete',
      label: formatMessage({ id: 'batchDeleteParticipants' }),
      danger: true,
      onClick: ({ selectedRows: rows }) => {
        const targets = (rows || []).filter(canBatchDelete);
        if (!targets.length) {
          message.warning(formatMessage({ id: 'batchNoEligibleParticipants' }));
          return;
        }
        modal.confirm({
          title: formatMessage({ id: 'batchDeleteParticipantsConfirm' }, { count: targets.length }),
          onOk: async () => {
            const result = await run(
              api.removeMember,
              { id: String(project.id), memberIds: targets.map(item => String(item.memberId)) },
              formatMessage({ id: 'batchDeleteParticipantsSuccess' }, { count: targets.length })
            );
            result && reload();
          }
        });
      }
    });
  } else {
    batchActions.push({
      key: 'batch-resend',
      label: formatMessage({ id: 'batchResendInvitationAction' }),
      onClick: ({ selectedRows: rows }) => {
        const targets = (rows || []).filter(canBatchResend);
        if (!targets.length) {
          message.warning(formatMessage({ id: 'batchNoEligibleParticipants' }));
          return;
        }
        setResending({ members: targets, project });
      }
    });
  }

  const table = (
    <>
      <BizUnit
        key={`${listKey}-${showAddParticipant ? 'add' : 'noadd'}-${showUploadPerformance ? 'perf' : 'noperf'}-${canDeleteParticipant ? 'del' : 'nodel'}-${projectId || ''}`}
        isNext
        name={locked ? 'talent-review-participant-fixed' : 'talent-review-participant'}
        apis={listApis}
        getColumns={getColumns}
        getActionList={({ data: item, ...actionProps }) => {
          const actions = [];
          if (item.viewStatus === 'memberSubmitted') {
            actions.push({
              ...actionProps,
              data: item,
              children: formatMessage({ id: 'viewPersonalReport' }),
              disabled: !item.clientUser?.id,
              onClick: () => openReport(item)
            });
          } else if (!canDeleteParticipant) {
            // 未开始不展示重新邀请（尚未到发送时机）
            actions.push({
              ...actionProps,
              data: item,
              children: formatMessage({ id: 'resendInvitation' }),
              onClick: () => setResending({ members: [item], project: item.project || project })
            });
          }
          if (showUploadPerformance && item.memberId) {
            actions.push({
              ...actionProps,
              data: item,
              children: formatMessage({ id: 'performanceEdit' }),
              onClick: () => setEditingPerformance(item)
            });
          }
          if (canDeleteParticipant && item.memberId) {
            actions.push({
              ...actionProps,
              data: item,
              children: formatMessage({ id: 'delete' }),
              confirm: true,
              isDelete: true,
              message: formatMessage({ id: 'deleteParticipantConfirm' }, { name: item.name }),
              onClick: async () => {
                const result = await run(
                  api.removeMember,
                  { id: String(project.id), memberId: String(item.memberId) },
                  formatMessage({ id: 'deleteParticipantSuccess' })
                );
                result && reload();
              }
            });
          }
          return actions;
        }}
        filter={{
          value: filterValue,
          onChange: value => {
            if (locked) {
              setFilterValue(value);
              return;
            }
            if (value.some(item => item.name === 'projectId')) {
              setFilterValue(value);
              return;
            }
            message.warning(formatMessage({ id: 'projectFilterRequired' }));
            setFilterValue([{ name: 'projectId', label: projectLabel, value: optionOf(project || projectList[0]) }, ...value]);
            // Filter 内部已移除该标签，受控值不变时不会回显，需重挂载
            reload();
          },
          list: locked
            ? [statusFilter, departmentFilter, positionFilter]
            : [
                { type: SuperSelectFilterItem, props: { name: 'projectId', label: projectLabel, single: true, options: projectList.map(optionOf) } },
                statusFilter,
                departmentFilter,
                positionFilter
              ]
        }}
        options={{
          bizName: formatMessage({ id: 'participants' }),
          keywordFilterLabel: formatMessage({ id: 'searchMember' }),
          mapFilterValue: BIZ_UNIT_FILTER,
          tableProps: {
            rowKey: 'id',
            pagination: { pageSize: 20 },
            buttonGroup: { list: toolbarButtons },
            rowSelection: Object.assign({}, getRowSelection(pageList), {
              getCheckboxProps: record => ({
                disabled: !(canDeleteParticipant ? canBatchDelete(record) : canBatchResend(record))
              })
            }),
            selectedRows,
            batchActions,
            dataFormat: data => {
              const list = Array.isArray(data?.pageData) ? data.pageData : Array.isArray(data?.list) ? data.list : [];
              queueMicrotask(() => setPageList(list));
              return Object.assign({}, data, { list, total: data?.totalCount ?? data?.total ?? list.length });
            }
          }
        }}
      >
        {renderProps => {
          const content = (
            <div className={style['page']}>
              <TablePageRender {...renderProps} withPage={false} />
            </div>
          );
          if (embedded) return content;
          return (
            <Page
              title={
                <Flex align="baseline" gap={12} wrap="wrap">
                  <span>{formatMessage({ id: 'participants' })}</span>
                  {project?.startTime ? (
                    <span className={style['muted']} style={{ fontSize: 12, fontWeight: 400 }}>
                      {formatMessage({ id: 'periodLabel' }, { start: formatDate(project.startTime), end: formatDate(project.endTime) })}
                    </span>
                  ) : null}
                </Flex>
              }
            >
              {content}
            </Page>
          );
        }}
      </BizUnit>
      {resending ? (
        <ResendModal
          members={resending.members}
          project={resending.project}
          onCancel={() => setResending(null)}
          onOk={async values => {
            const targets = (resending.members || []).filter(item => item?.memberId);
            const projectIdForResend = String(resending.project.id);
            const expires = dayjs(values.expires).endOf('day').toISOString();
            const result = await run(
              api.resendMember,
              {
                id: projectIdForResend,
                memberIds: targets.map(item => String(item.memberId)),
                expires
              },
              targets.length > 1
                ? formatMessage({ id: 'batchResendSuccess' }, { count: targets.length })
                : formatMessage({ id: 'resendSuccess' })
            );
            if (result) {
              setResending(null);
              reload();
            }
          }}
        />
      ) : null}
      {modifyingEvaluator && project ? (
        <ModifyEvaluatorModal
          member={modifyingEvaluator.member}
          project={project}
          onCancel={() => setModifyingEvaluator(null)}
          onOk={async ({ employeeId, evaluators }) => {
            const result = await run(
              api.saveEvaluators,
              { id: String(project.id), employeeIds: [employeeId], evaluators },
              formatMessage({ id: 'saveEvaluatorsSuccess' }, { saved: 1 })
            );
            if (!result) return false;
            if (result.errors?.length) {
              const names = result.errors.map(item => item.name).filter(Boolean);
              message.warning(
                names.length
                  ? formatMessage({ id: 'inviteScoreErrorsNamed' }, { count: result.errors.length, names: names.join('、') })
                  : formatMessage({ id: 'inviteScoreErrors' }, { count: result.errors.length })
              );
              return false;
            }
            setModifyingEvaluator(null);
            reload();
          }}
        />
      ) : null}
      {editingPerformance && project ? (
        <EditPerformanceModal
          member={editingPerformance}
          project={project}
          onCancel={() => setEditingPerformance(null)}
          onOk={async ({ totalScore, scoreScale }) => {
            const result = await run(
              api.performanceSave,
              {
                id: String(project.id),
                memberId: String(editingPerformance.memberId),
                totalScore,
                scoreScale
              },
              formatMessage({ id: 'performanceSaveSuccess' })
            );
            if (!result) return false;
            setEditingPerformance(null);
            reload();
          }}
        />
      ) : null}
      {uploadingPerformance && project ? (
        <PerformanceUploadModal
          project={project}
          onCancel={() => setUploadingPerformance(false)}
          onOk={async ({ file, scoreScale }) => {
            const result = await run(api.performanceUpload, { id: String(project.id), file, scoreScale }, formatMessage({ id: 'performanceUploadSuccess' }));
            if (!result) return false;
            setUploadingPerformance(false);
            reload();
          }}
        />
      ) : null}
    </>
  );

  return table;
};

const participantModules = [
  'components-core:Global@usePreset',
  'components-admin:BizUnit',
  'components-admin:BizUnit@TablePageRender',
  'components-core:Filter',
  'components-core:TablePage@Table'
];

/** 详情 Tab 等嵌入场景：固定当前项目，不可切换 */
export const ParticipantsPanel = createWithRemoteLoader({
  modules: participantModules
})(({ remoteModules, project, baseUrl, canInvite, canViewPosition }) => {
  const [usePreset, BizUnit, TablePageRender, Filter, Table] = remoteModules;
  if (!project?.id) return null;
  return (
    <MemberTable
      remoteModules={[BizUnit, TablePageRender, Filter, Table]}
      projects={[project]}
      usePreset={usePreset}
      baseUrl={baseUrl}
      fixedProject={project}
      embedded
      canInvite={!!canInvite}
      canViewPosition={!!canViewPosition}
    />
  );
});

const Participants = createWithRemoteLoader({
  modules: [...participantModules, 'components-core:Permissions@usePermissionsPass']
})(
  withLocale(({ remoteModules, guard, baseUrl, permissions }) => {
    const [usePreset, BizUnit, TablePageRender, Filter, Table, usePermissionsPass] = remoteModules;
    const { apis } = usePreset();
    const { formatMessage } = useIntl();
    const [searchParams] = useSearchParams();
    const canInvite = usePermissionsPass({ request: permissions.talentReviewInvite });
    const canViewPosition = usePermissionsPass({ request: [...(permissions.positionManagement || []), ...(permissions.marketPosition || [])] });
    const { data: projectData, isComplete } = useFetch(apis.talentSaas.tenant.talentReview.projectList);
    const projects = projectData?.pageData || [];

    return guard(
      !isComplete ? (
        <Page title={formatMessage({ id: 'participants' })}>
          <PageSpin />
        </Page>
      ) : !projects.length ? (
        <Page title={formatMessage({ id: 'participants' })}>
          <Empty description={formatMessage({ id: 'noProjects' })} />
        </Page>
      ) : (
        <MemberTable
          remoteModules={[BizUnit, TablePageRender, Filter, Table]}
          projects={projects}
          usePreset={usePreset}
          baseUrl={baseUrl}
          initialProjectId={searchParams.get('projectId')}
          canInvite={canInvite}
          canViewPosition={canViewPosition}
        />
      )
    );
  })
);

export default Participants;
