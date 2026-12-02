import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { App, Button, Flex, Modal, Spin } from 'antd';
import { EditOutlined, UserAddOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { Page } from '@kne/system-layout';
import dayjs from 'dayjs';
import withLocale from './withLocale';
import { StepBar } from './common';
import { useApiAction } from './useApiAction';
import { defaultInviteExpires, disableInviteExpiresDate, isInviteExpiresInvalid } from './inviteExpires';
import { createEmployeeOrgApi, employeeIdFromSelectValue, selectValueFromEmployeeId } from './employeeOrgSelect';
import style from './style.module.scss';

/** 默认上级：沿组织链找负责人（跳过本人）；默认同级：同组织第一位其他员工 */
const defaultEvaluators = (employee, { orgMap, employees, byTenantUser }) => {
  let superior;
  let org = employee.orgId ? orgMap.get(employee.orgId) : null;
  const seen = new Set();
  while (org && !seen.has(org.id)) {
    seen.add(org.id);
    const leader = org.leaderUserId ? byTenantUser.get(org.leaderUserId) : null;
    if (leader && leader.id !== employee.id) {
      superior = leader.id;
      break;
    }
    org = org.parentId ? orgMap.get(org.parentId) : null;
  }
  const peer = employees.find(item => item.id !== employee.id && item.id !== superior && item.orgId && item.orgId === employee.orgId)?.id;
  return { superior, peer };
};

const EvaluatorModal = ({ value, onCancel, onOk, TenantUserSelect, orgApi, userApi, employees }) => {
  const { formatMessage } = useIntl();
  const [superior, setSuperior] = useState(value?.superior);
  const [peer, setPeer] = useState(value?.peer);
  const [hr, setHr] = useState(value?.hr);
  const renderField = (roleValue, onChange) => (
    <TenantUserSelect.Input.Field
      value={selectValueFromEmployeeId(roleValue, employees)}
      onChange={next => onChange(employeeIdFromSelectValue(next))}
      single
      allowClear
      isPopup={false}
      placeholder={formatMessage({ id: 'selectFromOrgTree' })}
      orgApi={orgApi}
      userApi={userApi}
    />
  );
  return (
    <Modal open title={formatMessage({ id: 'modifyEvaluator' })} okText={formatMessage({ id: 'save' })} cancelText={formatMessage({ id: 'cancel' })} onCancel={onCancel} onOk={() => onOk({ superior, peer, hr })} width={520} destroyOnHidden>
      <Flex vertical gap={16}>
        <div>
          <div style={{ marginBottom: 8 }}>{formatMessage({ id: 'superior' })}</div>
          {renderField(superior, setSuperior)}
        </div>
        <div>
          <div style={{ marginBottom: 8 }}>{formatMessage({ id: 'peers' })}</div>
          {renderField(peer, setPeer)}
        </div>
        <div>
          <div style={{ marginBottom: 8 }}>{formatMessage({ id: 'hr' })}</div>
          {renderField(hr, setHr)}
        </div>
      </Flex>
    </Modal>
  );
};

const normalizeSelectList = value => {
  if (value == null || value === '') {
    return [];
  }
  return Array.isArray(value) ? value : [value];
};

const InvitationInner = ({ FormInfo, TenantUserSelect, project, source, baseUrl, usePreset }) => {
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
  const [editing, setEditing] = useState(null);

  const employees = useMemo(() => source.employees || [], [source.employees]);
  const context = useMemo(
    () => ({
      orgMap: new Map((source.orgs || []).map(item => [item.id, item])),
      employees,
      byTenantUser: new Map(employees.filter(item => item.tenantUserId).map(item => [item.tenantUserId, item]))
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

  const selectedIds = useMemo(
    () =>
      normalizeSelectList(selectedValue)
        .map(item => employeeIdFromSelectValue(item))
        .filter(id => empMap.has(id)),
    [selectedValue, empMap]
  );
  const selected = selectedIds.map(id => empMap.get(id)).filter(Boolean);
  const evaluatorsOf = emp => Object.assign({}, defaultEvaluators(emp, context), overrides[emp.id]);

  const evaluatorPayload = () => selected.reduce((result, emp) => Object.assign(result, { [emp.id]: evaluatorsOf(emp) }), {});

  const openModifyEvaluators = () => {
    if (!selected.length) {
      message.error(formatMessage({ id: 'participantsRequired' }));
      return;
    }
    setEditing(selected.length === 1 ? evaluatorsOf(selected[0]) : {});
  };

  const saveEvaluators = async () => {
    if (!selected.length) {
      message.error(formatMessage({ id: 'participantsRequired' }));
      return;
    }
    const result = await run(apis.talentSaas.tenant.talentReview.saveEvaluators, {
      id: project.id,
      employeeIds: selected.map(item => item.id),
      evaluators: evaluatorPayload()
    });
    if (!result) return;
    message.success(formatMessage({ id: 'saveEvaluatorsSuccess' }, { saved: result.saved || 0 }));
    if (result.errors?.length) {
      message.warning(formatMessage({ id: 'inviteScoreErrors' }, { count: result.errors.length }));
    }
  };

  const submit = async values => {
    if (isInviteExpiresInvalid(values.expires, project)) {
      message.error(formatMessage({ id: 'expiresAfterEnd' }));
      return;
    }
    const result = await run(apis.talentSaas.tenant.talentReview.projectInvite, {
      id: project.id,
      employeeIds: selected.map(item => item.id),
      evaluators: evaluatorPayload(),
      expires: values.expires ? dayjs(values.expires).endOf('day').toISOString() : undefined,
      needNotice: true
    });
    if (!result) return;
    message.success(formatMessage({ id: 'inviteSuccess' }, { invited: result.invited || 0, scoreInvited: result.scoreInvited || 0 }));
    if (result.errors?.length) {
      message.warning(formatMessage({ id: 'inviteScoreErrors' }, { count: result.errors.length }));
    }
    navigate(`${baseUrl}/participants?projectId=${project.id}`);
  };

  return (
    <Page
      title={
        <Flex align="baseline" gap={12}>
          {formatMessage({ id: 'sendInvitation' })}
          {step === 1 ? (
            <span className={style['muted']} style={{ fontWeight: 400 }}>
              {project.name}
            </span>
          ) : null}
        </Flex>
      }
      back
    >
      <Form data={{ expires: defaultInviteExpires(project.endTime) ? dayjs(defaultInviteExpires(project.endTime)) : undefined, assessmentDeadline: project.endTime ? dayjs(project.endTime) : undefined }} onSubmit={submit}>
        <div className={style['page']}>
          <StepBar items={[formatMessage({ id: 'selectParticipants' }), formatMessage({ id: 'invitationSetting' })]} current={step} />
          {step === 0 ? (
            <div className={style['invite-layout']}>
              <div className={style['org-panel']}>
                <Flex className={style['org-panel-title']} justify="space-between" align="center" gap={12}>
                  <span>{formatMessage({ id: 'selectParticipants' })}</span>
                  <Button type="link" size="small" icon={<EditOutlined />} disabled={!selected.length} onClick={openModifyEvaluators} style={{ padding: 0 }}>
                    {formatMessage({ id: 'modifyEvaluator' })}
                  </Button>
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
                  placeholder={formatMessage({ id: 'selectFromOrgTree' })}
                />
              </div>
            </div>
          ) : (
            <div className={style['info-form']}>
              <FormInfo
                title={formatMessage({ id: 'invitationSetting' })}
                column={2}
                list={[
                  <DatePicker name="expires" label={formatMessage({ id: 'reviewDeadline' })} rule="REQ" disabledDate={date => disableInviteExpiresDate(date, project)} />,
                  <DatePicker name="assessmentDeadline" label={formatMessage({ id: 'assessmentDeadline' })} tips={formatMessage({ id: 'notSupported' })} disabled />,
                  <Input name="contact" label={formatMessage({ id: 'contact' })} tips={formatMessage({ id: 'notSupported' })} disabled placeholder={formatMessage({ id: 'contactName' })} />,
                  <Input name="contactDetails" label={formatMessage({ id: 'contactDetails' })} tips={formatMessage({ id: 'notSupported' })} disabled placeholder={formatMessage({ id: 'contactPlaceholder' })} />
                ]}
              />
            </div>
          )}
        </div>
        <Page.Footer>
          <Button type="text" onClick={() => (step === 0 ? navigate(-1) : setStep(0))}>
            {formatMessage({ id: step === 0 ? 'cancel' : 'back' })}
          </Button>
          {step === 0 ? (
            <>
              <Button onClick={saveEvaluators} loading={submitting} disabled={!selected.length}>
                {formatMessage({ id: 'saveEvaluators' })}
              </Button>
              <Button
                type="primary"
                onClick={() => {
                  if (!selected.length) {
                    message.error(formatMessage({ id: 'participantsRequired' }));
                    return;
                  }
                  setStep(1);
                }}
              >
                {formatMessage({ id: 'next' })}
              </Button>
            </>
          ) : (
            <SubmitButton type="primary" loading={submitting}>
              {formatMessage({ id: 'invite' })} <UserAddOutlined />
            </SubmitButton>
          )}
        </Page.Footer>
        {editing ? (
          <EvaluatorModal
            value={editing}
            employees={employees}
            TenantUserSelect={TenantUserSelect}
            orgApi={employeeOrgApi}
            userApi={employeeUserApi}
            onCancel={() => setEditing(null)}
            onOk={values => {
              const ids = selected.map(item => item.id);
              const patch = ids.length === 1 ? values : Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
              setOverrides(current => ids.reduce((result, id) => Object.assign(result, { [id]: Object.assign({}, current[id], patch) }), Object.assign({}, current)));
              setEditing(null);
            }}
          />
        ) : null}
      </Form>
    </Page>
  );
};

const Invitation = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo', 'components-admin:Tenant@TenantUserSelect']
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [usePreset, FormInfo, TenantUserSelect] = remoteModules;
    const { apis } = usePreset();
    const { id } = useParams();
    const api = apis.talentSaas.tenant.talentReview;
    const { data: project } = useFetch(Object.assign({}, api.projectDetail, { params: { id } }));
    const { data: source } = useFetch(api.orgSource);
    if (!project || !source) {
      return guard(<Spin style={{ display: 'block', padding: 80 }} />);
    }
    return guard(<InvitationInner FormInfo={FormInfo} TenantUserSelect={TenantUserSelect} project={project} source={source} baseUrl={baseUrl} usePreset={usePreset} />);
  })
);

export default Invitation;
