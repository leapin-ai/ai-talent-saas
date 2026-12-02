import { useMemo } from 'react';
import classnames from 'classnames';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { InterviewList } from './Questionnaire';
import { prepareSchemaForPreview, withForcedShowIndex, countSchemaFields, isFormCreatorSchema } from './schemaUtils';
import style from './style.module.scss';

const padStep = n => String(n).padStart(2, '0');

/** 预览锁交互：内容 inert，外罩透明层负责禁用光标（inert 祖先会导致 ::after 也接不到 hover） */
const SchemaPreviewLocked = ({ className, children }) => (
  <div className={classnames(style['schema-preview-locked'], className)}>
    <div className={style['schema-preview-locked-body']} inert>
      {children}
    </div>
    <div className={style['schema-preview-locked-mask']} aria-hidden />
  </div>
);

/** 与 form-creator FocusStepsHeader 同结构：序号 / 下一步提示 / 标题 / 分段进度（预览只读） */
const FocusStepPreviewHeader = ({ index, total, title, nextTitle, locale }) => {
  const isEn = String(locale || '').startsWith('en');
  const isLast = index >= total - 1;
  const nextText = isLast ? (isEn ? 'Final step' : '最后一步') : isEn ? `Next: ${nextTitle || ''}` : `下一步：${nextTitle || ''}`;

  return (
    <div className={style['steps-focus-header']}>
      <div className={style['steps-focus-meta']}>
        <span className={style['steps-focus-count']}>
          <span className={style['steps-focus-count-current']}>{padStep(index + 1)}</span>
          <span className={style['steps-focus-count-total']}>/ {padStep(total)}</span>
        </span>
        <span className={style['steps-focus-next']} title={isLast ? undefined : nextTitle || undefined}>
          {nextText}
        </span>
      </div>
      <div className={style['steps-focus-title']}>{title}</div>
      <div className={style['steps-focus-track']} role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1}>
        {Array.from({ length: total }).map((_, i) => (
          <span key={i} className={classnames(style['steps-focus-segment'], i < index && style['is-done'], i === index && style['is-current'])} />
        ))}
      </div>
    </div>
  );
};

/**
 * 问卷预览 / 答卷展示：FormCreator SchemaRenderer 或 SchemaContent。
 * 确认/预览：focus steps 全量展开，每步 header 与填写态 FocusSteps 一致；条件题展开并标注。
 * 有 answers 时用 SchemaContent 只读展示答卷（保留 visibleWhen，按答案隐藏未触发题）。
 */
const QuestionnaireSchemaView = createWithRemoteLoader({
  modules: ['components-thirdparty:FormCreator@SchemaRenderer', 'components-thirdparty:FormCreator@SchemaContent']
})(({ remoteModules, schema, interview = [], answers, renderInterviewAnswer, locale = 'zh-CN', t, className, showSectionHead = true }) => {
  const [SchemaRenderer, SchemaContent] = remoteModules;
  const withAnswers = answers != null && typeof answers === 'object';
  const prepared = useMemo(() => {
    if (!isFormCreatorSchema(schema)) {
      return { schema: null, focusStepPreviews: null };
    }
    if (withAnswers) {
      return { schema: withForcedShowIndex(schema), focusStepPreviews: null };
    }
    return prepareSchemaForPreview(schema, locale);
  }, [schema, withAnswers, locale]);
  const previewSchema = prepared.schema;
  const focusStepPreviews = prepared.focusStepPreviews;
  const fieldCount = useMemo(() => countSchemaFields(schema), [schema]);
  const hasSchema = !!(previewSchema || focusStepPreviews?.length);

  if (!hasSchema && !interview?.length) {
    return null;
  }

  const shellClass = showSectionHead ? classnames(style['panel'], style['section']) : style['schema-plain'];

  const renderPreviewBody = () => {
    if (withAnswers && previewSchema) {
      return <SchemaContent schema={previewSchema} data={answers} />;
    }
    if (focusStepPreviews?.length) {
      return (
        <SchemaPreviewLocked className={style['focus-step-previews']}>
          {focusStepPreviews.map(step => (
            <section key={step.id} className={style['focus-step-preview']}>
              <FocusStepPreviewHeader index={step.index} total={step.total} title={step.title} nextTitle={step.nextTitle} locale={locale} />
              <div className={style['focus-step-preview-body']}>
                <SchemaRenderer schema={step.schema} preview showActions={false} />
              </div>
            </section>
          ))}
        </SchemaPreviewLocked>
      );
    }
    if (previewSchema) {
      return (
        <SchemaPreviewLocked>
          <SchemaRenderer schema={previewSchema} preview showActions={false} />
        </SchemaPreviewLocked>
      );
    }
    return null;
  };

  return (
    <>
      {hasSchema ? (
        <div className={classnames(shellClass, className)}>
          {showSectionHead ? (
            <div className={style['section-head']}>
              <span className={style['section-title']}>{t('questionnaireSection')}</span>
              <span className={style['section-hint']}>{t('questionHint', { count: fieldCount })}</span>
            </div>
          ) : null}
          {renderPreviewBody()}
        </div>
      ) : null}
      {interview?.length ? (
        <div className={classnames(shellClass, hasSchema && style['interview-block'])}>
          <div className={style['section-head']}>
            <span className={style['section-title']}>{t('interviewSection')}</span>
            <span className={style['section-hint']}>{t('interviewHint')}</span>
          </div>
          <InterviewList list={interview} t={t} renderAnswer={renderInterviewAnswer} />
        </div>
      ) : null}
    </>
  );
});

export default QuestionnaireSchemaView;
