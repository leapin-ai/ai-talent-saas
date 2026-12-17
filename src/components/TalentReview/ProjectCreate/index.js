import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, App, Button } from 'antd';
import { ArrowRightOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { Page } from '@kne/system-layout';
import withLocale from '../withLocale';
import { SectionCard, StepBar } from '../common';
import { useApiAction } from '../useApiAction';
import InfoFields, { isProjectPeriodEndAfterNow } from '../InfoFields';
import { DimensionInfo, ObjectInfo } from '../ProjectReadonly';
import StepObject from './StepObject';
import StepDimension from './StepDimension';
import StepAssessment from './StepAssessment';
import { applyModelAssessmentToValue, buildPayload, initialValue, projectToValue, translateMessage } from './utils';
import style from '../style.module.scss';

const ProjectCreate = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo']
})(
  withLocale(({ remoteModules, baseUrl, guard, project }) => {
    const [usePreset, FormInfo] = remoteModules;
    const { Form, SubmitButton } = FormInfo;
    const { apis } = usePreset();
    const api = apis.talentSaas.tenant.talentReview;
    const { formatMessage, locale } = useIntl();
    const { message, modal } = App.useApp();
    const navigate = useNavigate();
    const [step, setStep] = useState(0);
    const [value, setValue] = useState(() => (project ? projectToValue(project, { ungroupedLabel: formatMessage({ id: 'ungrouped' }) }) : initialValue()));
    const [run, submitting] = useApiAction(usePreset);
    const { data: modelData } = useFetch(Object.assign({}, api.modelList, { params: { perPage: 100, currentPage: 1 } }));
    const models = useMemo(() => (modelData?.pageData || []).filter(item => item.status !== 'closed'), [modelData]);
    const dimensionTypes = value.dimensions.filter(item => item.type && item.modelId).map(item => item.type);
    const isEdit = !!project;
    const dimensionEditable = !isEdit || project.sourceType === 'client';
    const questionsApi = useMemo(
      () => Object.assign({}, api.modelQuestions, value.digitalId ? { params: { digitalId: value.digitalId } } : {}),
      [api.modelQuestions, value.digitalId]
    );

    const groupNameRestored = useRef(false);
    useEffect(() => {
      if (!project || !modelData || groupNameRestored.current) return;
      groupNameRestored.current = true;
      const { dimensions, groupOrder } = projectToValue(project, { models: modelData.pageData || [], ungroupedLabel: formatMessage({ id: 'ungrouped' }) });
      setValue(current => Object.assign({}, current, { dimensions, groupOrder }));
    }, [project, modelData, formatMessage]);

    const steps = [formatMessage({ id: 'stepReviewInfo' }), formatMessage({ id: 'stepObjectInfo' }), formatMessage({ id: 'stepReviewDimension' }), formatMessage({ id: 'stepAssessmentSetting' })];

    const exit = () =>
      modal.confirm({
        title: formatMessage({ id: 'exitConfirm' }),
        onOk: () => navigate(isEdit ? `${baseUrl}/projects/${project.id}` : `${baseUrl}/projects`, { replace: true })
      });

    const submitInfo = info => {
      setValue(current => Object.assign({}, current, { info }));
      setStep(1);
    };

    const next = () => {
      if (step === 2 && dimensionEditable) {
        if (!value.digitalId) {
          message.error(formatMessage({ id: 'digitalRequired' }));
          return;
        }
        if (!value.modelId) {
          message.error(formatMessage({ id: 'modelRequired' }));
          return;
        }
        const valid = value.dimensions.filter(item => item.type && item.modelId && Object.keys(item.selected).length);
        if (!valid.length || valid.length !== value.dimensions.filter(item => item.type || item.modelId).length) {
          message.error(formatMessage({ id: 'dimensionRequired' }));
          return;
        }
        // 进入盘点设置前：若尚未按当前模型载入默认值，补一次（与选模型时逻辑一致）
        if (String(value.assessmentAppliedFromModelId || '') !== String(value.modelId)) {
          const model = models.find(item => String(item.id) === String(value.modelId));
          if (model) {
            setValue(current => applyModelAssessmentToValue(current, model));
          }
        }
      }
      setStep(step + 1);
    };

    const uploadPerformanceIfNeeded = async projectId => {
      const file = value.performance?.file;
      if (!value.performance?.enable || !file?.contentBase64 || !projectId) {
        return true;
      }
      const uploaded = await run(
        api.performanceUpload,
        {
          id: projectId,
          file: { contentBase64: file.contentBase64, filename: file.filename },
          scoreScale: String(value.performance.scoreScale || 100)
        },
        formatMessage({ id: 'performanceUploadSuccess' })
      );
      return !!uploaded;
    };

    const submit = async () => {
      const contentLocale = value.info?.language || locale;
      const payload = buildPayload(value, {
        locale: contentLocale,
        questionnaireTitle: translateMessage(contentLocale, 'stepObjectInfo'),
        dimensionName: type => translateMessage(contentLocale, type)
      });
      if (!isEdit) {
        const result = await run(api.projectCreate, payload, formatMessage({ id: 'createSuccess' }));
        if (!result) return;
        await uploadPerformanceIfNeeded(result.id);
        navigate(`${baseUrl}/projects/${result.id}?tab=participants`);
        return;
      }
      if (!dimensionEditable || value.questionnaireLocked) {
        delete payload.setting.questionnaire;
        delete payload.setting.questionnaireResult;
      }
      // 合并已有 setting.options，避免只带 reviewPeriod 时冲掉其它扩展字段
      payload.setting.options = Object.assign({}, project.setting?.options || {}, payload.setting.options || {});
      const result = await run(api.projectSave, Object.assign({ id: project.id }, payload), formatMessage({ id: 'saveSuccess' }));
      if (!result) return;
      await uploadPerformanceIfNeeded(project.id);
      // replace 避免详情←编辑←详情…一页页退回
      navigate(`${baseUrl}/projects/${project.id}`, { replace: true });
    };

    const readonlyTip = id => <Alert type="info" showIcon message={formatMessage({ id })} style={{ marginBottom: 16 }} />;

    const renderObject = () => {
      if (dimensionEditable && !value.questionnaireLocked) {
        return <StepObject questions={value.questions} onChange={questions => setValue(current => Object.assign({}, current, { questions }))} />;
      }
      return (
        <>
          {readonlyTip(dimensionEditable ? 'questionnaireReadonly' : 'adminProjectReadonly')}
          <SectionCard flat title={formatMessage({ id: 'reviewObjectInfo' })}>
            <ObjectInfo setting={project.setting} />
          </SectionCard>
        </>
      );
    };

    const renderDimension = () => {
      if (dimensionEditable) {
        return <StepDimension value={value} models={models} questionsApi={questionsApi} onChange={setValue} />;
      }
      return (
        <>
          {readonlyTip('adminProjectReadonly')}
          <SectionCard flat title={formatMessage({ id: 'addReviewDimension' })}>
            <DimensionInfo project={project} />
          </SectionCard>
        </>
      );
    };

    const pageShell = children => (
      <div className={style['page']}>
        <StepBar items={steps} current={step} />
        <div className={style['card']} style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: 24 }}>{children}</div>
        </div>
      </div>
    );

    // 外层只包第 0 步：后续步骤各自有 FormInfo Form，不能再套一层 <form>
    if (step === 0) {
      return guard(
        <Page title={formatMessage({ id: isEdit ? 'editProject' : 'newReviewProject' })} back>
          <Form
            data={Object.assign({ language: 'zh-CN' }, value.info)}
            onSubmit={submitInfo}
            rules={{
              PERIOD_END_AFTER_NOW: value =>
                isProjectPeriodEndAfterNow(value)
                  ? { result: true, errMsg: '' }
                  : { result: false, errMsg: formatMessage({ id: 'projectEndAfterNow' }) }
            }}
          >
            {pageShell(<InfoFields />)}
            <Page.Footer>
              <Button onClick={exit}>{formatMessage({ id: 'exit' })}</Button>
              <SubmitButton type="primary">
                {formatMessage({ id: 'next' })} <ArrowRightOutlined />
              </SubmitButton>
            </Page.Footer>
          </Form>
        </Page>
      );
    }

    return guard(
      <Page title={formatMessage({ id: isEdit ? 'editProject' : 'newReviewProject' })} back>
        {pageShell(
          <>
            {step === 1 ? renderObject() : null}
            {step === 2 ? renderDimension() : null}
            {step === 3 ? (
              <StepAssessment
                value={value.assessment}
                dimensionTypes={dimensionTypes}
                performance={value.performance}
                locale={locale}
                onChange={assessment => setValue(current => Object.assign({}, current, { assessment }))}
                onPerformanceChange={performance => setValue(current => Object.assign({}, current, { performance: Object.assign({}, current.performance || {}, performance) }))}
              />
            ) : null}
          </>
        )}
        <Page.Footer>
          <Button onClick={exit}>{formatMessage({ id: 'exit' })}</Button>
          <Button onClick={() => setStep(step - 1)}>{formatMessage({ id: 'back' })}</Button>
          {step < steps.length - 1 ? (
            <Button type="primary" onClick={next}>
              {formatMessage({ id: 'next' })} <ArrowRightOutlined />
            </Button>
          ) : (
            <Button type="primary" loading={submitting} onClick={submit}>
              {formatMessage({ id: 'save' })} <ArrowRightOutlined />
            </Button>
          )}
        </Page.Footer>
      </Page>
    );
  })
);

export default ProjectCreate;
