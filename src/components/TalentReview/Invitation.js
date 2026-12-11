import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { App, Button, Flex } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { Page } from '@kne/system-layout';
import dayjs from 'dayjs';
import get from 'lodash/get';
import withLocale from './withLocale';
import { StepBar } from './common';
import { MANUAL_ROLES, ROLE_MESSAGE_ID } from './constants';
import { useApiAction } from './useApiAction';
import { defaultInviteExpires, disableInviteExpiresDate, isInviteExpiresInvalid } from './inviteExpires';
import { createEmployeeOrgApi, employeeIdFromSelectValue, selectValueFromEmployeeId } from './employeeOrgSelect';
import PageSpin from '../../commons/PageSpin';
import style from './style.module.scss';

/** 默认上级：消费 orgSelectSource 的 leaderEmployeeIds（跳过本人）；多人则空并停；默认同级随机 */
const defaultEvaluators = (employee, { orgMap, employees }) => {
  let superior;
  let org = employee.orgId ? orgMap.get(employee.orgId) : null;
  const seen = new Set();
  while (org && !seen.has(org.id)) {
    seen.add(org.id);
    const candidates = (Array.isArray(org.leaderEmployeeIds) ? org.leaderEmployeeIds : [])
      .map(String)
      .filter(id => id && id !== String(employee.id));
    if (org.leaderResolveStatus === 'multiple' || candidates.length > 1) {
      superior = undefined;
      break;
    }
    if (candidates.length === 1) {
      superior = candidates[0];
      break;
    }
    org = org.parentId ? orgMap.get(org.parentId) : null;
  }
  const peers = employees.filter(item => item.id !== employee.id && item.id !== superior && item.orgId && item.orgId === employee.orgId);
  const peer = peers.length ? peers[Math.floor(Math.random() * peers.length)].id : undefined;
  return { superior, peer };
};

const normalizeSelectList = value => {
  if (value == null || value === '') {
    return [];
  }
  return Array.isArray(value) ? value : [value];
};

const roleWeightOf = (project, role) => Number(get(project, `setting.manualRoleWeight.${role}`)) || 0;

/** 项目已有参与人 → 雇员 id（与 TenantUserSelect / selectPeople 的 id 对齐） */
const existingParticipantEmployeeIds = (pageData, employees = []) => {
  const empById = new Map((employees || []).map(item => [String(item.id), item]));
  const ids = new Set();
  (pageData || [])
    .filter(item => item.nodeType === 'member')
    .forEach(member => {
      const byNo = member.employeeNo != null && member.employeeNo !== '' ? String(member.employeeNo) : '';
      if (byNo && empById.has(byNo)) {
        ids.add(byNo);
        return;
      }
      const email = member.email ? String(member.email).toLowerCase() : '';
      if (email) {
        const hit = (employees || []).find(item => item.email && String(item.email).toLowerCase() === email);
        if (hit) {
          ids.add(String(hit.id));
          return;
        }
      }
      const phone = member.phone ? String(member.phone) : '';
      if (phone) {
        const hit = (employees || []).find(item => item.phone && String(item.phone) === phone);
        if (hit) ids.add(String(hit.id));
      }
    });
  return [...ids];
};

/**
 * 批量选择评估人；仅展示权重大于 0 的角色，确认时空值不覆盖。
 * 完成时按参与人过滤：评估人=本人的角色不写入，并清除该角色上已有的本人配置。
 */
const BatchEvaluatorModal = createWithRemoteLoader({
  modules: ['components-core:Modal']
})(({ remoteModules, roles, selectedIds = [], TenantUserSelect, orgApi, userApi, employees, onCancel, onOk }) => {
  const [Modal] = remoteModules;
  const { formatMessage } = useIntl();
  const { message } = App.useApp();
  const [values, setValues] = useState({});
  const setRole = (role, next) => setValues(current => Object.assign({}, current, { [role]: next }));
  return (
    <Modal
      open
      title={formatMessage({ id: 'batchSelectEvaluators' })}
      confirmText={formatMessage({ id: 'save' })}
      cancelText={formatMessage({ id: 'cancel' })}
      onClose={onCancel}
      onConfirm={() => {
        const patch = {};
        roles.forEach(role => {
          if (values[role]) patch[role] = values[role];
        });
        if (!Object.keys(patch).length) {
          onOk({});
          return;
        }
        let skippedSelf = 0;
        const perPerson = {};
        selectedIds.forEach(id => {
          const nextPatch = {};
          const clearRoles = [];
          Object.keys(patch).forEach(role => {
            if (patch[role] != null && String(patch[role]) === String(id)) {
              skippedSelf += 1;
              clearRoles.push(role);
              return;
            }
            nextPatch[role] = patch[role];
          });
          perPerson[id] = { nextPatch, clearRoles };
        });
        if (skippedSelf) {
          message.warning(formatMessage({ id: 'batchEvaluatorSkippedSelf' }, { count: skippedSelf }));
        }
        onOk(perPerson);
      }}
    >
      <Flex vertical gap={16}>
        {roles.map(role => (
          <div key={role}>
            <div style={{ marginBottom: 8 }}>{formatMessage({ id: ROLE_MESSAGE_ID[role] })}</div>
            <TenantUserSelect.Input.Field
              value={selectValueFromEmployeeId(values[role], employees)}
              onChange={next => setRole(role, employeeIdFromSelectValue(next))}
              single
              allowClear
              isPopup={false}
              placeholder={formatMessage({ id: 'selectFromOrgTree' })}
              orgApi={orgApi}
              userApi={userApi}
            />
          </div>
        ))}
      </Flex>
    </Modal>
  );
});

const InvitationInner = ({ FormInfo, TenantUserSelect, Table, project, source, existingMemberPageData, baseUrl, usePreset }) => {
  const { Form, SubmitButton, fields } = FormInfo;
  const { Input, DatePicker } = fields;
  const { formatMessage } = useIntl();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const { apis } = usePreset();
  const [run, submitting] = useApiAction(usePreset);
  const [step, setStep] = useState(0);
  const [selectedValue, setSelectedValue] = useState([]);
  const [overrides, setOverrides] = useState({});
  const [batchOpen, setBatchOpen] = useState(false);

  const enableManual = !!project.setting?.enableManualScore;
  const activeRoles = useMemo(() => (enableManual ? MANUAL_ROLES.filter(role => roleWeightOf(project, role) > 0) : []), [enableManual, project]);
  const stepItems = useMemo(() => {
    const items = [formatMessage({ id: 'selectParticipants' })];
    if (enableManual) {
      items.push(formatMessage({ id: 'selectEvaluators' }));
    }
    items.push(formatMessage({ id: 'invitationSetting' }));
    return items;
  }, [enableManual, formatMessage]);
  const lastStep = stepItems.length - 1;
  const isSelectStep = step === 0;
  const isEvaluatorStep = enableManual && step === 1;
  const isInviteStep = step === lastStep;

  const employees = useMemo(() => source.employees || [], [source.employees]);
  const context = useMemo(
    () => ({
      orgMap: new Map((source.orgs || []).map(item => [item.id, item])),
      employees
    }),
    [source.orgs, employees]
  );
  const empMap = useMemo(() => new Map(employees.map(item => [item.id, item])), [employees]);
  const employeeOrgApi = useMemo(
    () =>
      createEmployeeOrgApi({
        orgs: source.orgs,
        employees,
        ungroupedLabel: formatMessage({ id: 'ungrouped' })
      }),
    [source.orgs, employees, formatMessage]
  );
  const employeeUserApi = apis.talentSaas.tenant.employee.selectPeople;
  const disabledParticipantIds = useMemo(
    () => existingParticipantEmployeeIds(existingMemberPageData, employees),
    [existingMemberPageData, employees]
  );

  const selectedIds = useMemo(
    () =>
      normalizeSelectList(selectedValue)
        .map(item => employeeIdFromSelectValue(item))
        .filter(id => empMap.has(id)),
    [selectedValue, empMap]
  );
  const selectedIdsKey = selectedIds.join(',');
  const selected = selectedIds.map(id => empMap.get(id)).filter(Boolean);

  // 仅给新选中的人填默认评估人（平级随机一次后写入 overrides，避免重渲染抖动）
  useEffect(() => {
    setOverrides(current => {
      let changed = false;
      const next = {};
      selectedIds.forEach(id => {
        if (current[id]) {
          next[id] = current[id];
          return;
        }
        const emp = empMap.get(id);
        if (!emp) return;
        next[id] = defaultEvaluators(emp, context);
        changed = true;
      });
      if (Object.keys(current).some(id => !next[id])) {
        changed = true;
      }
      return changed ? next : current;
    });
  }, [selectedIdsKey, empMap, context, selectedIds]);

  const evaluatorsOf = emp => overrides[emp.id] || defaultEvaluators(emp, context);

  const setEvaluatorRole = (employeeId, role, value) => {
    if (value != null && String(value) === String(employeeId)) {
      message.error(formatMessage({ id: 'evaluatorCannotBeSelf' }));
      return;
    }
    setOverrides(current =>
      Object.assign({}, current, {
        [employeeId]: Object.assign({}, current[employeeId] || {}, { [role]: value })
      })
    );
  };

  const evaluatorPayload = () =>
    selected.reduce((result, emp) => {
      const all = evaluatorsOf(emp);
      const filtered = {};
      activeRoles.forEach(role => {
        if (all[role] && String(all[role]) !== String(emp.id)) filtered[role] = all[role];
      });
      return Object.assign(result, { [emp.id]: filtered });
    }, {});

  const isEvaluatorsComplete = () =>
    selected.every(emp => {
      const values = evaluatorsOf(emp);
      return activeRoles.every(role => !!values[role] && String(values[role]) !== String(emp.id));
    });

  const warnScoreErrors = errors => {
    const names = (errors || []).map(item => item.name).filter(Boolean);
    if (names.length) {
      message.warning(formatMessage({ id: 'inviteScoreErrorsNamed' }, { count: errors.length, names: names.join('、') }));
      return;
    }
    message.warning(formatMessage({ id: 'inviteScoreErrors' }, { count: errors.length }));
  };

  const submit = async values => {
    if (isInviteExpiresInvalid(values.expires, project)) {
      message.error(formatMessage({ id: 'expiresAfterEnd' }));
      return;
    }
    const result = await run(apis.talentSaas.tenant.talentReview.projectInvite, {
      id: project.id,
      employeeIds: selected.map(item => item.id),
      evaluators: enableManual ? evaluatorPayload() : {},
      expires: values.expires ? dayjs(values.expires).endOf('day').toISOString() : undefined,
      needNotice: true
    });
    if (!result) return;
    message.success(
      formatMessage(
        { id: result.deferred ? 'inviteScheduledSuccess' : 'inviteSuccess' },
        { invited: result.invited || 0, scoreInvited: result.scoreInvited || 0 }
      )
    );
    if (result.errors?.length) {
      warnScoreErrors(result.errors);
    }
    navigate(`${baseUrl}/participants?projectId=${project.id}`);
  };

  const goNext = async () => {
    if (!selected.length) {
      message.error(formatMessage({ id: 'participantsRequired' }));
      return;
    }
    if (isEvaluatorStep) {
      if (!isEvaluatorsComplete()) {
        message.error(formatMessage({ id: 'evaluatorsRequired' }));
        return;
      }
      const result = await run(apis.talentSaas.tenant.talentReview.saveEvaluators, {
        id: project.id,
        employeeIds: selected.map(item => item.id),
        evaluators: evaluatorPayload()
      });
      if (!result) return;
      if (result.errors?.length) {
        warnScoreErrors(result.errors);
        return;
      }
    }
    setStep(current => Math.min(current + 1, lastStep));
  };

  const goBack = () => {
    if (isSelectStep) {
      navigate(-1);
      return;
    }
    setStep(current => Math.max(current - 1, 0));
  };

  const renderRoleSelect = (employeeId, role, roleValue) => (
    <TenantUserSelect.Input.Field
      value={selectValueFromEmployeeId(roleValue, employees)}
      onChange={next => setEvaluatorRole(employeeId, role, employeeIdFromSelectValue(next))}
      single
      allowClear
      isPopup={false}
      placeholder={formatMessage({ id: 'selectFromOrgTree' })}
      orgApi={employeeOrgApi}
      userApi={employeeUserApi}
      disabledIds={[String(employeeId)]}
      disabledLabel={() => formatMessage({ id: 'evaluatorCannotBeSelf' })}
    />
  );

  const evaluatorColumns = [
    {
      name: 'name',
      title: formatMessage({ id: 'participants' }),
      width: 160,
      fixed: 'left',
      type: 'other',
      getValueOf: item => (
        <div>
          <div>{item.name}</div>
          {item.email ? (
            <div className={style['muted']} style={{ fontSize: 12 }}>
              {item.email}
            </div>
          ) : null}
        </div>
      )
    },
    ...activeRoles.map(role => ({
      name: role,
      title: formatMessage({ id: ROLE_MESSAGE_ID[role] }),
      width: 220,
      type: 'other',
      getValueOf: item => renderRoleSelect(item.id, role, item[role])
    }))
  ];

  const evaluatorDataSource = selected.map(emp => Object.assign({ id: emp.id, name: emp.name, email: emp.email }, evaluatorsOf(emp)));

  return (
    <Page
      title={
        <Flex align="baseline" gap={12}>
          {formatMessage({ id: 'addParticipant' })}
          {isInviteStep ? (
            <span className={style['muted']} style={{ fontWeight: 400 }}>
              {project.name}
            </span>
          ) : null}
        </Flex>
      }
      back
    >
      <Form
        data={{
          reviewEndTime: project.endTime ? dayjs(project.endTime) : undefined,
          expires: defaultInviteExpires(project.endTime) ? dayjs(defaultInviteExpires(project.endTime)) : undefined,
          ownerName: project.setting?.owner?.name || '-'
        }}
        onSubmit={submit}
      >
        <div className={style['page']}>
          <StepBar items={stepItems} current={step} />
          {isSelectStep ? (
            <div className={style['invite-layout']}>
              <div className={style['org-panel']}>
                <Flex className={style['org-panel-title']} justify="space-between" align="center" gap={12}>
                  <span>{formatMessage({ id: 'selectParticipants' })}</span>
                </Flex>
                <TenantUserSelect.Field
                  single={false}
                  value={selectedValue}
                  onChange={setSelectedValue}
                  orgApi={employeeOrgApi}
                  userApi={employeeUserApi}
                  height={480}
                  showSelectedFooter
                  allowSelectAll
                  disabledIds={disabledParticipantIds}
                  disabledLabel={() => formatMessage({ id: 'alreadyParticipant' })}
                  placeholder={formatMessage({ id: 'selectFromOrgTree' })}
                />
              </div>
            </div>
          ) : null}
          {isEvaluatorStep ? (
            <div className={style['info-form']}>
              <Flex className={style['section-title']} justify="space-between" align="center" gap={12} style={{ marginBottom: 12 }}>
                <span>{formatMessage({ id: 'selectEvaluators' })}</span>
                <Button type="link" size="small" icon={<EditOutlined />} disabled={!selected.length || !activeRoles.length} onClick={() => setBatchOpen(true)} style={{ padding: 0 }}>
                  {formatMessage({ id: 'batchSelectEvaluators' })}
                </Button>
              </Flex>
              <Table
                name="talent-review-invite-evaluators"
                rowKey="id"
                controllerOpen={false}
                dataSource={evaluatorDataSource}
                columns={evaluatorColumns}
                pagination={evaluatorDataSource.length > 10 ? { pageSize: 10 } : false}
                scroll={{ x: 160 + activeRoles.length * 220 }}
              />
              {batchOpen ? (
                <BatchEvaluatorModal
                  roles={activeRoles}
                  selectedIds={selectedIds}
                  TenantUserSelect={TenantUserSelect}
                  orgApi={employeeOrgApi}
                  userApi={employeeUserApi}
                  employees={employees}
                  onCancel={() => setBatchOpen(false)}
                  onOk={perPerson => {
                    if (perPerson && Object.keys(perPerson).length) {
                      setOverrides(current => {
                        const next = Object.assign({}, current);
                        Object.keys(perPerson).forEach(id => {
                          const { nextPatch = {}, clearRoles = [] } = perPerson[id] || {};
                          const merged = Object.assign({}, current[id] || {}, nextPatch);
                          clearRoles.forEach(role => {
                            delete merged[role];
                          });
                          next[id] = merged;
                        });
                        return next;
                      });
                    }
                    setBatchOpen(false);
                  }}
                />
              ) : null}
            </div>
          ) : null}
          {isInviteStep ? (
            <div className={style['info-form']}>
              <FormInfo
                title={formatMessage({ id: 'invitationSetting' })}
                column={2}
                list={[
                  <DatePicker name="reviewEndTime" label={formatMessage({ id: 'reviewDeadline' })} disabled />,
                  <DatePicker name="expires" label={formatMessage({ id: 'assessmentDeadline' })} rule="REQ" disabledDate={date => disableInviteExpiresDate(date, project)} />,
                  <Input name="ownerName" label={formatMessage({ id: 'projectOwner' })} disabled />
                ]}
              />
            </div>
          ) : null}
        </div>
        <Page.Footer>
          <Button type="text" onClick={goBack}>
            {formatMessage({ id: isSelectStep ? 'cancel' : 'back' })}
          </Button>
          {isSelectStep || isEvaluatorStep ? (
            <Button type="primary" loading={isEvaluatorStep && submitting} onClick={goNext}>
              {formatMessage({ id: 'next' })}
            </Button>
          ) : (
            <SubmitButton type="primary" loading={submitting}>
              {formatMessage({ id: 'confirm' })}
            </SubmitButton>
          )}
        </Page.Footer>
      </Form>
    </Page>
  );
};

const Invitation = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo', 'components-admin:Tenant@TenantUserSelect', 'components-core:TablePage@Table']
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [usePreset, FormInfo, TenantUserSelect, Table] = remoteModules;
    const { apis } = usePreset();
    const { id } = useParams();
    const api = apis.talentSaas.tenant.talentReview;
    const { data: project } = useFetch(Object.assign({}, api.projectDetail, { params: { id } }));
    const { data: source } = useFetch(api.orgSource);
    const { data: projectOrg, isComplete: orgReady } = useFetch(Object.assign({}, api.projectOrg, { params: { id } }));
    if (!project || !source || !orgReady) {
      return guard(<PageSpin />);
    }
    return guard(
      <InvitationInner
        FormInfo={FormInfo}
        TenantUserSelect={TenantUserSelect}
        Table={Table}
        project={project}
        source={source}
        existingMemberPageData={projectOrg?.pageData || []}
        baseUrl={baseUrl}
        usePreset={usePreset}
      />
    );
  })
);

export default Invitation;
