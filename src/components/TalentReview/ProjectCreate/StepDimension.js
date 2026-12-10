import { useEffect, useMemo, useState } from 'react';
import classnames from 'classnames';
import { Button, Checkbox, Collapse, Empty, Flex } from 'antd';
import { ClockCircleOutlined, PlusOutlined, ApartmentOutlined, HolderOutlined, UserOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import { DIMENSION_TYPES } from '../constants';
import { SectionCard } from '../common';
import { applyModelAssessmentToValue, buildPreviewGroups, createDimension, questionGroup } from './utils';
import PageSpin from '../../../commons/PageSpin';
import style from '../style.module.scss';

const ANSWER_TYPE_LABELS = { video: 'answerTypeVideo', audio: 'answerTypeAudio', single: 'questionTypeSingle', multiple: 'questionTypeMultiple' };

const buildSelectedFromQuestions = (pageData, model, ungroupedLabel) => {
  const selected = {};
  (pageData || []).forEach(question => {
    const id = question.questionDigitalId;
    if (!id) return;
    const { name } = questionGroup(question, model, ungroupedLabel);
    selected[id] = { title: question.title, answerType: question.answerType, groupName: name };
  });
  return selected;
};

const QuestionPicker = ({ api, model, language, digitalId, selected, onToggle, autoSelectAll, onAutoSelectDone }) => {
  const { formatMessage } = useIntl();
  const ungroupedLabel = formatMessage({ id: 'ungrouped' });
  const selectedMap = selected || {};
  const { data, isLoading } = useFetch(
    Object.assign({}, api, { params: Object.assign({}, api.params, { questionModelId: model.id, language, digitalId }) })
  );
  const groups = useMemo(() => {
    const map = new Map();
    (data?.pageData || []).forEach(question => {
      const { code, name } = questionGroup(question, model, ungroupedLabel);
      if (!map.has(code)) map.set(code, { code, name, list: [] });
      map.get(code).list.push(question);
    });
    return [...map.values()];
  }, [data, model, ungroupedLabel]);

  useEffect(() => {
    if (!autoSelectAll || isLoading || !data) return;
    onAutoSelectDone(buildSelectedFromQuestions(data.pageData, model, ungroupedLabel));
  }, [autoSelectAll, isLoading, data, model, ungroupedLabel, onAutoSelectDone]);

  if (isLoading) return <PageSpin padding={24} />;
  if (!groups.length) return <Empty description={formatMessage({ id: 'noQuestions' })} />;

  return (
    <Collapse
      bordered={false}
      style={{ background: 'transparent' }}
      items={groups.map(group => {
        const count = group.list.filter(item => item.questionDigitalId && selectedMap[item.questionDigitalId]).length;
        return {
          key: group.code,
          className: style['question-group'],
          label: group.name,
          extra: <span className={style['grid-badge']}>{formatMessage({ id: 'selectedCount' }, { count })}</span>,
          children: group.list.map(question => {
            const id = question.questionDigitalId;
            const checked = !!(id && selectedMap[id]);
            return (
              <div key={question.id} className={classnames(style['question-item'], { [style['is-checked']]: checked })}>
                <Checkbox checked={checked} disabled={!id} onChange={e => onToggle(id, e.target.checked ? { title: question.title, answerType: question.answerType, groupName: group.name } : null)}>
                  {question.title}
                </Checkbox>
              </div>
            );
          })
        };
      })}
    />
  );
};

const DimensionBlock = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules, index, value, usedTypes, model, questionsApi, onChange, onRemove, digitalId }) => {
  const [FormInfo] = remoteModules;
  const { Form, fields } = FormInfo;
  const { Select } = fields;
  const { formatMessage } = useIntl();
  const questionLanguage = model?.language || 'zh-CN';
  const canPickQuestions = !!(digitalId && value.type && model);
  return (
    <div className={style['dimension-block']}>
      <Flex justify="space-between" align="center">
        <div className={style['dimension-block-title']}>{formatMessage({ id: 'reviewDimensionN' }, { index: index + 1 })}</div>
        {onRemove ? (
          <Button type="link" danger size="small" onClick={onRemove}>
            {formatMessage({ id: 'removeDimension' })}
          </Button>
        ) : null}
      </Flex>
      <Form key={`dim-type-${value.key}-${value.type || ''}`} data={{ type: value.type }}>
        <FormInfo
          column={1}
          list={[
            <Select
              name="type"
              label={formatMessage({ id: 'reviewDimension' })}
              rule="REQ"
              block
              placeholder={!digitalId ? formatMessage({ id: 'selectDigitalFirst' }) : !model ? formatMessage({ id: 'selectModelFirst' }) : formatMessage({ id: 'select' })}
              disabled={!digitalId || !model}
              options={DIMENSION_TYPES.map(type => ({ value: type, label: formatMessage({ id: type }), disabled: usedTypes.includes(type) && type !== value.type }))}
              onChange={type => {
                if (!model?.id) {
                  onChange(Object.assign({}, value, { type }));
                  return;
                }
                onChange(Object.assign({}, value, { type, modelId: model.id, modelName: model.name || '', selected: {}, autoSelectAll: true }));
              }}
            />
          ]}
        />
      </Form>
      <div className={style['field']} style={{ marginBottom: 0 }}>
        <div className={style['field-label']}>{formatMessage({ id: 'selectQuestions' })}</div>
        <div className={style['field-control']}>
          {canPickQuestions ? (
            <QuestionPicker
              key={`${digitalId}-${model.id}-${value.type}-${questionLanguage}`}
              api={questionsApi}
              model={model}
              language={questionLanguage}
              digitalId={digitalId}
              selected={value.selected}
              autoSelectAll={!!value.autoSelectAll}
              onAutoSelectDone={selected => onChange(Object.assign({}, value, { selected, autoSelectAll: false }))}
              onToggle={(id, meta) => {
                const selected = Object.assign({}, value.selected);
                if (meta) selected[id] = meta;
                else delete selected[id];
                onChange(Object.assign({}, value, { selected, autoSelectAll: false }));
              }}
            />
          ) : (
            <Empty
              description={
                <span>
                  {formatMessage({ id: 'noQuestions' })}
                  <br />
                  <span className={style['muted']}>{formatMessage({ id: 'noQuestionsDesc' })}</span>
                </span>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
});

const Preview = ({ dimensions, groupOrder, onOrderChange }) => {
  const { formatMessage } = useIntl();
  const groups = buildPreviewGroups(dimensions, groupOrder);
  const total = groups.reduce((sum, item) => sum + item.list.length, 0);
  const [dragKey, setDragKey] = useState(null);
  const [overKey, setOverKey] = useState(null);
  const handleDrop = targetKey => {
    if (dragKey && dragKey !== targetKey) {
      const keys = groups.map(item => item.key).filter(key => key !== dragKey);
      keys.splice(keys.indexOf(targetKey) + (groups.findIndex(item => item.key === dragKey) < groups.findIndex(item => item.key === targetKey) ? 1 : 0), 0, dragKey);
      onOrderChange(keys);
    }
    setDragKey(null);
    setOverKey(null);
  };
  return (
    <div className={style['preview-panel']}>
      <div className={style['section-title']}>{formatMessage({ id: 'previewTitle' })}</div>
      <div className={style['muted']} style={{ fontSize: 12, marginTop: 4 }}>
        {formatMessage({ id: 'previewDesc' })}
      </div>
      {total ? (
        <div className={style['muted']} style={{ fontSize: 12, marginTop: 8 }}>
          <ClockCircleOutlined /> {formatMessage({ id: 'estimatedTime' }, { min: total * 2, max: total * 3 })}
        </div>
      ) : null}
      {groups.map((group, index) => (
        <div
          key={group.key}
          className={classnames(style['preview-card'], { [style['is-dragging']]: dragKey === group.key, [style['is-drag-over']]: overKey === group.key && dragKey !== group.key })}
          draggable={groups.length > 1}
          onDragStart={e => {
            e.dataTransfer.effectAllowed = 'move';
            setDragKey(group.key);
          }}
          onDragOver={e => {
            if (!dragKey) return;
            e.preventDefault();
            if (overKey !== group.key) setOverKey(group.key);
          }}
          onDrop={e => {
            e.preventDefault();
            handleDrop(group.key);
          }}
          onDragEnd={() => {
            setDragKey(null);
            setOverKey(null);
          }}
        >
          <Flex justify="space-between" gap={8} align="flex-start">
            <strong>
              {groups.length > 1 ? <HolderOutlined className={style['drag-handle']} /> : null}
              {formatMessage({ id: 'questionN' }, { index: index + 1 })}. {group.name}
            </strong>
            <Flex gap={4} wrap="wrap" justify="flex-end">
              {(group.types || []).map(type => (
                <span key={type} className={style['dimension-tag']} title={formatMessage({ id: type })}>
                  {formatMessage({ id: type })}
                </span>
              ))}
            </Flex>
          </Flex>
          {group.list.map((meta, i) => (
            <div key={meta.id} style={{ marginTop: 8 }}>
              Q{i + 1}: {meta.title}
              {meta.answerType ? <span className={style['muted']}> ({ANSWER_TYPE_LABELS[meta.answerType] ? formatMessage({ id: ANSWER_TYPE_LABELS[meta.answerType] }) : meta.answerType})</span> : null}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

/** 模型 setting.dimensions 里的类型；没有则默认潜力 */
const resolveModelDimensionTypes = model => {
  const setting = model?.setting || model?.options?.setting || {};
  const fromModel = (Array.isArray(setting.dimensions) ? setting.dimensions : [])
    .map(item => item?.type)
    .filter(type => DIMENSION_TYPES.includes(type));
  const unique = [...new Set(fromModel)];
  return unique.length ? unique : [DIMENSION_TYPES[0]];
};

/** 顶部选定模型后，同步到各维度并触发全选题目；尚无类型时按模型默认维度展开 */
const applyModelToDimensions = (dimensions, model, { autoSelect = true } = {}) => {
  if (!model) {
    return dimensions.map(item => Object.assign({}, item, { modelId: undefined, modelName: '', selected: {}, autoSelectAll: false }));
  }
  const synced = (dimensions || []).map(item =>
    Object.assign({}, item, {
      modelId: String(model.id),
      modelName: model.name || '',
      selected: autoSelect ? {} : item.selected,
      autoSelectAll: autoSelect && !!item.type
    })
  );
  if (synced.some(item => item.type)) {
    return synced;
  }
  return resolveModelDimensionTypes(model).map(type =>
    Object.assign({}, createDimension(), {
      type,
      modelId: String(model.id),
      modelName: model.name || '',
      selected: {},
      autoSelectAll: !!autoSelect
    })
  );
};

const StepDimension = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo']
})(({ remoteModules, value, models, questionsApi, onChange }) => {
  const [usePreset, FormInfo] = remoteModules;
  const { Form, fields } = FormInfo;
  const { Select } = fields;
  const { apis } = usePreset();
  const { formatMessage } = useIntl();
  const { dimensions, digitalId, modelId } = value;
  const selectedModel = useMemo(() => models.find(item => String(item.id) === String(modelId)), [models, modelId]);
  const usedTypes = dimensions.map(item => item.type).filter(Boolean);
  const setDimensions = next =>
    onChange(current => Object.assign({}, current, { dimensions: typeof next === 'function' ? next(current.dimensions || []) : next }));
  const { data: digitalData } = useFetch(apis.talentSaas.tenant.talentReview.digitalList);
  const digitalOptions = useMemo(
    () =>
      (digitalData?.pageData || []).map(item => ({
        value: item.id,
        label: item.isDefault ? `${item.name}${formatMessage({ id: 'defaultDigitalSuffix' })}` : item.name
      })),
    [digitalData, formatMessage]
  );
  const modelOptions = useMemo(() => models.map(item => ({ value: String(item.id), label: item.name })), [models]);

  // 未选手动数字人时，自动落到客户默认数字人（可改）；用函数式更新避免与模型 effect 互相覆盖
  useEffect(() => {
    if (digitalId || !digitalData?.pageData?.length) {
      return;
    }
    const preferred = digitalData.pageData.find(item => item.isDefault) || digitalData.pageData[0];
    if (!preferred?.id) {
      return;
    }
    onChange(current => (current.digitalId ? current : Object.assign({}, current, { digitalId: preferred.id })));
  }, [digitalData, digitalId, onChange]);

  // 仅一个模型时自动选中，并按模型默认维度展开 / 触发全选题目；同步盘点设置默认值
  useEffect(() => {
    if (modelId || models.length !== 1) {
      return;
    }
    const only = models[0];
    onChange(current => {
      if (current.modelId) {
        return current;
      }
      return applyModelAssessmentToValue(
        Object.assign({}, current, {
          modelId: String(only.id),
          modelName: only.name || '',
          dimensions: applyModelToDimensions(current.dimensions || [], only, { autoSelect: true })
        }),
        only
      );
    });
  }, [models, modelId, onChange]);

  // 已选模型但维度类型仍空时（如 Form 回填不同步），按模型默认维度补齐
  useEffect(() => {
    if (!selectedModel || !modelId) {
      return;
    }
    if ((dimensions || []).some(item => item.type)) {
      return;
    }
    onChange(current => {
      if ((current.dimensions || []).some(item => item.type)) {
        return current;
      }
      const model = models.find(item => String(item.id) === String(current.modelId));
      if (!model) {
        return current;
      }
      return Object.assign({}, current, {
        dimensions: applyModelToDimensions(current.dimensions || [], model, { autoSelect: true })
      });
    });
  }, [selectedModel, modelId, dimensions, models, onChange]);

  // 已选模型但盘点设置尚未按该模型载入（如先回填 modelId、后 models 到位）
  useEffect(() => {
    if (!selectedModel || !modelId) {
      return;
    }
    if (String(value.assessmentAppliedFromModelId || '') === String(modelId)) {
      return;
    }
    onChange(current => {
      if (String(current.assessmentAppliedFromModelId || '') === String(current.modelId)) {
        return current;
      }
      const model = models.find(item => String(item.id) === String(current.modelId));
      return model ? applyModelAssessmentToValue(current, model) : current;
    });
  }, [selectedModel, modelId, models, onChange, value.assessmentAppliedFromModelId]);

  const onDigitalChange = nextDigitalId => {
    onChange(current => {
      const model = models.find(item => String(item.id) === String(current.modelId));
      return Object.assign({}, current, {
        digitalId: nextDigitalId || undefined,
        dimensions: applyModelToDimensions(current.dimensions || [], model, { autoSelect: !!model })
      });
    });
  };

  const onModelChange = (nextModelId, option) => {
    const model = models.find(item => String(item.id) === String(nextModelId));
    onChange(current => {
      const next = Object.assign({}, current, {
        modelId: nextModelId ? String(nextModelId) : undefined,
        modelName: model?.name || option?.label || '',
        dimensions: applyModelToDimensions(current.dimensions || [], model, { autoSelect: true })
      });
      return model ? applyModelAssessmentToValue(next, model) : Object.assign({}, next, { assessmentAppliedFromModelId: undefined });
    });
  };

  return (
    <Flex vertical gap={32}>
      <SectionCard flat className={style['form-flat']} icon={<UserOutlined />} title={formatMessage({ id: 'digitalAndModel' })}>
        <Form key={`digital-model-${digitalId || ''}-${modelId || ''}`} data={{ digitalId, modelId }}>
          <Flex gap={16} className={style['form-flat-row']}>
            <div className={style['form-flat-col']}>
              <FormInfo
                column={1}
                list={[
                  <Select
                    name="digitalId"
                    label={formatMessage({ id: 'digitalAvatar' })}
                    rule="REQ"
                    block
                    showSearch
                    optionFilterProp="label"
                    allowClear
                    placeholder={formatMessage({ id: 'select' })}
                    options={digitalOptions}
                    onChange={onDigitalChange}
                  />
                ]}
              />
            </div>
            <div className={style['form-flat-col']}>
              <FormInfo
                column={1}
                list={[
                  <Select
                    name="modelId"
                    label={formatMessage({ id: 'modelName' })}
                    rule="REQ"
                    block
                    showSearch
                    optionFilterProp="label"
                    allowClear
                    placeholder={digitalId ? formatMessage({ id: 'select' }) : formatMessage({ id: 'selectDigitalFirst' })}
                    disabled={!digitalId}
                    options={modelOptions}
                    onChange={onModelChange}
                  />
                ]}
              />
            </div>
          </Flex>
        </Form>
      </SectionCard>
      <SectionCard
        flat
        className={style['form-flat']}
        icon={<ApartmentOutlined />}
        title={formatMessage({ id: 'addReviewDimension' })}
        extra={
          <Button
            size="small"
            icon={<PlusOutlined />}
            disabled={!digitalId || !modelId || dimensions.length >= DIMENSION_TYPES.length}
            onClick={() =>
              setDimensions(list => [
                ...list,
                Object.assign({}, createDimension(), selectedModel ? { modelId: String(selectedModel.id), modelName: selectedModel.name || '' } : {})
              ])
            }
          >
            {formatMessage({ id: 'addDimension' })}
          </Button>
        }
      >
        <div className={style['dimension-layout']}>
          <div>
            {dimensions.map((dim, index) => (
              <DimensionBlock
                key={dim.key}
                index={index}
                value={dim}
                usedTypes={usedTypes}
                model={selectedModel}
                questionsApi={questionsApi}
                digitalId={digitalId}
                onChange={next => setDimensions(list => list.map(item => (item.key === dim.key ? next : item)))}
                onRemove={dimensions.length > 1 ? () => setDimensions(list => list.filter(item => item.key !== dim.key)) : null}
              />
            ))}
          </div>
          <Preview
            dimensions={dimensions}
            groupOrder={value.groupOrder}
            onOrderChange={groupOrder => onChange(current => Object.assign({}, current, { groupOrder }))}
          />
        </div>
      </SectionCard>
    </Flex>
  );
});

export default StepDimension;
