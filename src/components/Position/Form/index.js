import { useEffect, useState } from 'react';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useNavigate, useParams } from 'react-router-dom';
import { App, Button, Flex } from 'antd';
import { MdWorkOutline, MdInfoOutline, MdOutlineGroupAdd } from 'react-icons/md';
import { Card } from '@kne/react-box';
import '@kne/react-box/dist/index.css';
import Fetch from '@kne/react-fetch';
import merge from 'lodash/merge';
import { useIsMobile } from '@kne/responsive-utils';
import { Page } from '@kne/system-layout';
import CreateFormInner, { buildJdFromPosition, pickCreateEmployees, pickCreateManagers } from '@components/TenantAdmin/ReadinessFlow/CreateFormInner';
import { TENANT_ADMIN_PERMISSIONS } from '@components/TenantAdmin/constants';
import withLocale from '../withLocale';
import BaseFormInner, { createPaySalary, pickBasicPayload, savePosition, toSavePayload } from '../PositionForm';
import style from './style.module.scss';
import './index.scss';

const FORM_INFO_CLASS = 'position-form-info';
const DEFAULT_PRIMARY = '#4183F0';

const positionListPath = (baseUrl, listPath) => {
  const suffix = listPath || '/strategy/position';
  return baseUrl ? `${baseUrl}${suffix}` : suffix;
};

const stripRichTextToPlain = value => {
  if (value == null || value === '') {
    return value;
  }
  return String(value)
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
};

const hasValue = value => {
  if (value == null) {
    return false;
  }
  if (typeof value === 'string') {
    return value.replace(/<[^>]*>/g, '').trim().length > 0;
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (typeof value === 'object') {
    if (value.id != null || value.value != null) {
      return true;
    }
    if (value.min != null || value.max != null || value.amount != null) {
      return true;
    }
    return Object.keys(value).length > 0;
  }
  return true;
};

const isBasicsComplete = formData => {
  const data = formData || {};
  const basics = pickBasicPayload(data);
  return hasValue(basics.name) && hasValue(basics.tenantOrgId) && hasValue(data.description);
};

const computeCompleteness = formData => {
  const data = formData || {};
  const checks = [
    hasValue(data.name),
    hasValue(data.tenantOrgId),
    hasValue(data.language),
    hasValue(data.locationType),
    data.locationType === 'remote' ? true : hasValue(data.location),
    hasValue(data.capacity),
    hasValue(data.salary),
    hasValue(data.description),
    hasValue(data.requirement)
  ];
  const filled = checks.filter(Boolean).length;
  return Math.round((filled / checks.length) * 100);
};

const CompletenessCard = ({ FormInfo }) => {
  const { useFormContext } = FormInfo;
  const { formData } = useFormContext();
  const { formatMessage } = useIntl();
  const percent = computeCompleteness(formData);

  return (
    <div className={style['completeness-card']}>
      <div className={style['completeness-head']}>
        <p className={style['completeness-label']}>{formatMessage({ id: 'position.completenessTitle' })}</p>
        <span className={style['completeness-percent']}>{percent}%</span>
      </div>
      <div className={style['completeness-track']}>
        <div className={style['completeness-bar']} style={{ width: `${percent}%` }} />
      </div>
      <p className={style['completeness-desc']}>{formatMessage({ id: 'position.completenessDesc' })}</p>
    </div>
  );
};

const EditPageTitleBridge = ({ FormInfo, setPageShell, formatMessage }) => {
  const { useFormContext } = FormInfo;
  const { formData } = useFormContext();

  useEffect(() => {
    setPageShell({
      title: formData?.name || formatMessage({ id: 'position.editTitle' })
    });
  }, [formData?.name, formatMessage, setPageShell]);

  return null;
};

const CreateSteps = ({ step, formatMessage }) => {
  const items = [
    { key: 1, label: formatMessage({ id: 'position.createStepBasics' }) },
    { key: 2, label: formatMessage({ id: 'position.createStepInvite' }) }
  ];
  return (
    <div className={style['create-header']}>
      <p className={style['create-lead']}>{formatMessage({ id: 'position.createLead' })}</p>
      <ol className={style['create-steps']}>
        {items.map(item => {
          const isCurrent = step === item.key;
          const isDone = step > item.key;
          return (
            <li key={item.key} className={`${style['create-step']}${isCurrent ? ` ${style['is-current']}` : ''}${isDone ? ` ${style['is-done']}` : ''}`}>
              <span className={style['create-step-index']}>{item.key}</span>
              <span className={style['create-step-label']}>{item.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

const InviteAfterCreate = ({ FormInfo, ajax, apis, position, baseUrl, cardColor, presetApis, listPath }) => {
  const { Form, SubmitButton } = FormInfo;
  const { message } = App.useApp();
  const { formatMessage, locale } = useIntl();
  const navigate = useNavigate();
  const themeColor = cardColor || DEFAULT_PRIMARY;
  const systemLanguage = locale === 'zh-CN' ? 'zh-CN' : 'en-US';
  const orgListApi = apis.orgList || presetApis?.tenant?.orgList;
  const userListApi = apis.userList || presetApis?.talentSaas?.tenant?.userList;

  const goList = () => {
    navigate(positionListPath(baseUrl, listPath), { replace: true });
  };

  const goDetail = () => {
    navigate(`${positionListPath(baseUrl, listPath)}/${position.id}`, { replace: true });
  };

  const onSubmit = async formData => {
    try {
      const { data: res } = await ajax(
        Object.assign({}, apis.startReadiness, {
          data: {
            positionId: String(position.id),
            roleName: String(formData.roleName || position.name || '').trim(),
            jd: String(formData.jd || buildJdFromPosition(position) || '').trim(),
            language: formData.language || position.language,
            hasStaffQuestionnaire: !!formData.hasStaffQuestionnaire,
            managers: pickCreateManagers(formData),
            employees: formData.hasStaffQuestionnaire ? pickCreateEmployees(formData) : []
          }
        })
      );
      if (res.code !== 0) {
        return false;
      }
      message.success(formatMessage({ id: 'position.readinessStartSuccess' }));
      goDetail();
    } catch (e) {
      if (!e?.handled) {
        message.error(e?.message || formatMessage({ id: 'position.readinessStartFailed' }));
      }
      return false;
    }
  };

  return (
    <Form
      className={style['form']}
      data={{
        positionId: String(position.id),
        language: systemLanguage,
        hasStaffQuestionnaire: true,
        roleName: position.name || '',
        jd: buildJdFromPosition(position),
        managers: null,
        manualManagers: [],
        employees: [],
        manualEmployees: []
      }}
      onSubmit={onSubmit}
    >
      <CreateSteps step={2} formatMessage={formatMessage} />
      <div className={style['body']}>
        <Card
          className={style['main-card']}
          theme="ribbon"
          color={themeColor}
          hover={false}
          title={
            <Flex align="center" gap={12}>
              <span className={style['section-icon']}>
                <MdOutlineGroupAdd size={17} />
              </span>
              <span>{formatMessage({ id: 'position.createInviteTitle' })}</span>
            </Flex>
          }
          description={formatMessage({ id: 'position.createInviteDesc' })}
        >
          <CreateFormInner fixedPosition={position} orgApi={orgListApi} userApi={userListApi} />
        </Card>
      </div>
      <Page.Footer>
        <Button onClick={goList}>{formatMessage({ id: 'position.createInviteSkip' })}</Button>
        <SubmitButton type="primary">{formatMessage({ id: 'position.createInviteSubmit' })}</SubmitButton>
      </Page.Footer>
    </Form>
  );
};

const FormPageInner = ({ FormInfo, useFormModal, ajax, apis, action, baseUrl, listPath, data, cardColor, setPageShell, canInvite, presetApis, createdPosition, setCreatedPosition }) => {
  const { Form, SubmitButton } = FormInfo;
  const formModal = useFormModal();
  const { message } = App.useApp();
  const { formatMessage } = useIntl();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const isEdit = action === 'edit';
  const themeColor = cardColor || DEFAULT_PRIMARY;
  const resolvedListPath = listPath || '/strategy/position';

  const goBack = () => {
    navigate(positionListPath(baseUrl, resolvedListPath));
  };

  const formData = typeof data === 'object' && data ? data : undefined;

  const onSubmit = async values => {
    if (!isBasicsComplete(values)) {
      message.warning(formatMessage({ id: 'position.completeBasicsHint' }));
      return false;
    }

    const payload = toSavePayload(values);
    if (isEdit) {
      const resData = await savePosition({ ajax, apis, payload, record: data });
      if (resData.code !== 0) {
        return false;
      }
      message.success(formatMessage({ id: 'position.saveSuccess' }));
    } else {
      const { data: resData } = await ajax(
        typeof apis.create === 'function'
          ? apis.create({ formData: payload, options: {} })
          : merge({}, apis.create, {
              data: payload
            })
      );
      if (resData.code !== 0) {
        return false;
      }
      message.success(formatMessage({ id: 'position.createSuccess' }));
      const created = resData.data;
      const positionId = created?.id;
      if (positionId) {
        const snapshot = {
          id: String(positionId),
          name: created.name || payload.name || '',
          language: created.language || payload.language || 'zh-CN',
          description: created.description || payload.description || '',
          requirement: created.requirement || payload.requirement || '',
          developmentGoal: created.developmentGoal || payload.developmentGoal || '',
          assessmentStatus: created.assessmentStatus || 'pending'
        };
        if (canInvite && typeof setCreatedPosition === 'function') {
          setCreatedPosition(snapshot);
          return;
        }
        navigate(positionListPath(baseUrl, resolvedListPath), { replace: true });
        return;
      }
    }
    goBack();
  };

  if (!isEdit && createdPosition) {
    return <InviteAfterCreate FormInfo={FormInfo} ajax={ajax} apis={apis} position={createdPosition} baseUrl={baseUrl} cardColor={cardColor} presetApis={presetApis} listPath={resolvedListPath} />;
  }

  const tips = [formatMessage({ id: 'position.formTip1' }), formatMessage({ id: 'position.formTip2' }), formatMessage({ id: 'position.formTip3' }), formatMessage({ id: 'position.formTip4' })];

  return (
    <Form className={style['form']} data={formData} rules={{ PAY_SALARY: createPaySalary(formatMessage) }} onSubmit={onSubmit}>
      {isEdit && setPageShell ? <EditPageTitleBridge FormInfo={FormInfo} setPageShell={setPageShell} formatMessage={formatMessage} /> : null}
      {!isEdit ? <CreateSteps step={1} formatMessage={formatMessage} /> : null}
      <div className={style['body']}>
        <Card
          className={style['main-card']}
          theme="ribbon"
          color={themeColor}
          hover={false}
          title={
            <Flex align="center" gap={12}>
              <span className={style['section-icon']}>
                <MdWorkOutline size={17} />
              </span>
              <span>{formatMessage({ id: 'position.formBasicInfo' })}</span>
            </Flex>
          }
          description={formatMessage({ id: 'position.formDescription' })}
        >
          <BaseFormInner apis={apis} variant="content" formModal={formModal} isEdit={isEdit} ajax={ajax} recordData={data} className={FORM_INFO_CLASS} outer={<div />} />
        </Card>

        {!isMobile && (
          <aside className={style['aside']}>
            <Card
              theme="inset"
              color={themeColor}
              hover={false}
              title={formatMessage({ id: 'position.formTipsTitle' })}
              extra={<span className={style['tip-count']}>{tips.length}</span>}
              description={formatMessage({ id: 'position.formTipsDesc' })}
            >
              <ul className={style['tip-list']}>
                {tips.map(text => (
                  <li key={text} className={style['tip-item']}>
                    <span className={style['tip-dot']} />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
              <div className={style['tip-note']}>
                <MdInfoOutline size={15} className={style['tip-note-icon']} />
                <span>{formatMessage({ id: 'position.formTipsNote' })}</span>
              </div>
            </Card>
            <CompletenessCard FormInfo={FormInfo} />
          </aside>
        )}
      </div>

      <Page.Footer>
        <Button onClick={goBack}>{formatMessage({ id: 'position.cancel' })}</Button>
        <SubmitButton type="primary">{isEdit ? formatMessage({ id: 'position.save' }) : formatMessage({ id: 'position.create' })}</SubmitButton>
      </Page.Footer>
    </Form>
  );
};

const EditFormPageShell = ({ data, FormInfo, useFormModal, ajax, apis, action, baseUrl, listPath, cardColor, shellChildren, pageTitle, canInvite, presetApis }) => {
  const [pageShell, setPageShell] = useState({ title: data?.name });

  const content = (
    <FormPageInner
      FormInfo={FormInfo}
      useFormModal={useFormModal}
      ajax={ajax}
      apis={apis}
      action={action}
      baseUrl={baseUrl}
      listPath={listPath}
      data={data}
      cardColor={cardColor}
      setPageShell={setPageShell}
      canInvite={canInvite}
      presetApis={presetApis}
    />
  );

  if (typeof shellChildren === 'function') {
    const title = pageShell?.title ?? data?.name ?? pageTitle;
    return shellChildren({ children: content, title });
  }

  return content;
};

const CreateFormPageShell = ({ FormInfo, useFormModal, ajax, apis, action, baseUrl, listPath, data, cardColor, shellChildren, pageTitle, canInvite, presetApis }) => {
  const [createdPosition, setCreatedPosition] = useState(null);
  const { formatMessage } = useIntl();
  const title = createdPosition ? formatMessage({ id: 'position.createInviteTitle' }) : pageTitle;

  const content = (
    <FormPageInner
      FormInfo={FormInfo}
      useFormModal={useFormModal}
      ajax={ajax}
      apis={apis}
      action={action}
      baseUrl={baseUrl}
      listPath={listPath}
      data={data}
      cardColor={cardColor}
      canInvite={canInvite}
      presetApis={presetApis}
      createdPosition={createdPosition}
      setCreatedPosition={setCreatedPosition}
    />
  );

  if (typeof shellChildren === 'function') {
    return shellChildren({ children: content, title });
  }

  return content;
};

const FormPage = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:FormInfo@useFormModal', 'components-core:Global@usePreset', 'components-core:Global@useGlobalValue', 'components-core:Permissions@usePermissionsPass']
})(
  withLocale(({ remoteModules, apis, baseUrl, listPath, action: actionProp, children }) => {
    const [FormInfo, useFormModal, usePreset, useGlobalValue, usePermissionsPass] = remoteModules;
    const { ajax, apis: presetApis } = usePreset();
    const themeToken = useGlobalValue('themeToken') || {};
    const cardColor = themeToken.colorPrimary || DEFAULT_PRIMARY;
    const { formatMessage } = useIntl();
    const { id } = useParams();
    const action = actionProp || (id ? 'edit' : 'create');
    const pageTitle = action === 'edit' ? formatMessage({ id: 'position.editTitle' }) : formatMessage({ id: 'position.createTitle' });
    const canInvite = usePermissionsPass({ request: TENANT_ADMIN_PERMISSIONS.positionInvite });

    const renderInner = data => {
      if (action === 'edit') {
        return (
          <EditFormPageShell
            data={data}
            FormInfo={FormInfo}
            useFormModal={useFormModal}
            ajax={ajax}
            apis={apis}
            action={action}
            baseUrl={baseUrl}
            listPath={listPath}
            cardColor={cardColor}
            shellChildren={children}
            pageTitle={pageTitle}
            canInvite={canInvite}
            presetApis={presetApis}
          />
        );
      }

      return (
        <CreateFormPageShell
          FormInfo={FormInfo}
          useFormModal={useFormModal}
          ajax={ajax}
          apis={apis}
          action={action}
          baseUrl={baseUrl}
          listPath={listPath}
          data={data}
          cardColor={cardColor}
          shellChildren={children}
          pageTitle={pageTitle}
          canInvite={canInvite}
          presetApis={presetApis}
        />
      );
    };

    if (action === 'edit') {
      return (
        <Fetch
          {...Object.assign({}, apis.detail, {
            params: { id }
          })}
          render={({ data }) => {
            const org = (data.orgEnums || []).find(item => item.value === data.tenantOrgId);
            const prepared = Object.assign({}, data, {
              tenantOrgId: org ? { name: org.description, id: org.value } : data.tenantOrgId,
              description: stripRichTextToPlain(data.description),
              requirement: stripRichTextToPlain(data.requirement)
            });
            return renderInner(prepared);
          }}
        />
      );
    }

    return renderInner();
  })
);

export default FormPage;
