import { useMemo } from 'react';
import { Alert } from 'antd';
import classnames from 'classnames';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { InterviewList } from './Questionnaire';
import { prepareSchemaForPreview, withForcedShowIndex, countSchemaFields, isFormCreatorSchema } from './schemaUtils';
import style from './style.module.scss';

/**
 * 问卷预览 / 答卷展示：FormCreator SchemaRenderer 或 SchemaContent。
 * 预览：steps 平铺为分组 + 条件题展开并标注「满足条件时显示」；展示一律强制 showIndex。
 * 有 answers 时用 SchemaContent 只读展示答卷（保留 visibleWhen，按答案隐藏未触发题）。
 * 矩阵 / 分步 / 嵌套样式走 form-creator 组件自身，宿主不再覆盖。
 */
const QuestionnaireSchemaView = createWithRemoteLoader({
  modules: ['components-thirdparty:FormCreator@SchemaRenderer', 'components-thirdparty:FormCreator@SchemaContent']
})(({ remoteModules, schema, interview = [], answers, renderInterviewAnswer, locale = 'zh-CN', t, className, showSectionHead = true }) => {
  const [SchemaRenderer, SchemaContent] = remoteModules;
  const withAnswers = answers != null && typeof answers === 'object';
  const prepared = useMemo(() => {
    if (!isFormCreatorSchema(schema)) {
      return { schema: null, flattenedSteps: false };
    }
    if (withAnswers) {
      return { schema: withForcedShowIndex(schema), flattenedSteps: false };
    }
    return prepareSchemaForPreview(schema, locale);
  }, [schema, withAnswers, locale]);
  const previewSchema = prepared.schema;
  const fieldCount = useMemo(() => countSchemaFields(schema), [schema]);

  if (!previewSchema && !interview?.length) {
    return null;
  }

  const shellClass = showSectionHead ? classnames(style['panel'], style['section']) : style['schema-plain'];

  return (
    <>
      {previewSchema ? (
        <div className={classnames(shellClass, className)}>
          {showSectionHead ? (
            <div className={style['section-head']}>
              <span className={style['section-title']}>{t('questionnaireSection')}</span>
              <span className={style['section-hint']}>{t('questionHint', { count: fieldCount })}</span>
            </div>
          ) : null}
          {!withAnswers && prepared.flattenedSteps ? <Alert className={style['preview-steps-tip']} type="info" showIcon message={t('stepsFlattenedTip')} /> : null}
          {withAnswers ? <SchemaContent schema={previewSchema} data={answers} /> : <SchemaRenderer schema={previewSchema} preview showActions={false} />}
        </div>
      ) : null}
      {interview?.length ? (
        <div className={shellClass}>
          {showSectionHead ? (
            <div className={style['section-head']}>
              <span className={style['section-title']}>{t('interviewSection')}</span>
              <span className={style['section-hint']}>{t('interviewHint')}</span>
            </div>
          ) : null}
          <InterviewList list={interview} t={t} renderAnswer={renderInterviewAnswer} />
        </div>
      ) : null}
    </>
  );
});

export default QuestionnaireSchemaView;
