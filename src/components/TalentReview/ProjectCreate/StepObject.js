import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, Empty, Flex, Input, Switch, Tooltip } from 'antd';
import { DeleteOutlined, EditOutlined, EyeOutlined, HolderOutlined, PlusOutlined } from '@ant-design/icons';
import { ReactSortable } from 'react-sortablejs';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { QUESTION_TYPES } from '../constants';
import QuestionnaireView from '../QuestionnaireView';
import { buildPresetQuestion, buildQuestionnaire, createQuestion, DEFAULT_OBJECT_PRESETS, isChoiceQuestion, localizeQuestions, translateMessage } from './utils';
import style from '../style.module.scss';

const QUESTION_SORT_SCOPE = 'object-questions';
const getSortHandleProps = scope => ({ 'data-sort-handle': scope });
const noop = () => {};

const letter = index => String.fromCharCode(65 + index);

const typeLabel = (type, formatMessage) => {
  const item = QUESTION_TYPES.find(t => t.value === type);
  return item ? formatMessage({ id: item.labelId }) : type;
};

const hasOptions = type => !!QUESTION_TYPES.find(t => t.value === type)?.hasOptions;

const QuestionFields = ({ FormInfo }) => {
  const { formatMessage } = useIntl();
  const { formData } = FormInfo.useFormContext();
  const { MultiField, fields } = FormInfo;
  const { Input: FormInput, Select, RadioGroup, Switch: FormSwitch } = fields;
  return (
    <FormInfo
      column={2}
      list={[
        <FormInput name="title" label={formatMessage({ id: 'questionText' })} rule="REQ LEN-0-200" placeholder={formatMessage({ id: 'enter' })} block />,
        <Select
          name="type"
          label={formatMessage({ id: 'questionType' })}
          rule="REQ"
          options={QUESTION_TYPES.map(item => ({
            value: item.value,
            disabled: item.disabled,
            label: item.disabled ? (
              <Tooltip title={formatMessage({ id: 'notSupported' })}>
                <span>{formatMessage({ id: item.labelId })}</span>
              </Tooltip>
            ) : (
              formatMessage({ id: item.labelId })
            )
          }))}
        />,
        <RadioGroup
          name="required"
          label={formatMessage({ id: 'requiredField' })}
          options={[
            { value: true, label: formatMessage({ id: 'yes' }) },
            { value: false, label: formatMessage({ id: 'no' }) }
          ]}
        />,
        hasOptions(formData.type) ? <MultiField name="options" label={formatMessage({ id: 'options' })} rule="REQ LEN-0-100" field={FormInput} placeholder={formatMessage({ id: 'optionPlaceholder' })} block /> : null,
        <FormSwitch name="showInReport" label={formatMessage({ id: 'showInReport' })} />,
        formData.showInReport ? (
          <FormInput
            name="reportTitle"
            label={formatMessage({ id: 'reportDisplayTitle' })}
            rule="LEN-0-60"
            placeholder={formData.title || formatMessage({ id: 'reportDisplayTitlePlaceholder' })}
            block
          />
        ) : null,
        hasOptions(formData.type) ? <FormSwitch name="showInTalentPortrait" label={formatMessage({ id: 'showInTalentPortrait' })} /> : null
      ].filter(Boolean)}
    />
  );
};

const QuestionModal = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules, value, onCancel, onOk }) => {
  const [FormInfo] = remoteModules;
  const { FormModal } = FormInfo;
  const { formatMessage } = useIntl();
  return (
    <FormModal
      open
      width={560}
      title={formatMessage({ id: value.title ? 'editQuestion' : 'addQuestion' })}
      saveText={formatMessage({ id: 'save' })}
      cancelText={formatMessage({ id: 'cancel' })}
      onClose={onCancel}
      formProps={{
        data: Object.assign({}, value, {
          options: value.options?.length ? value.options : [''],
          showInReport: !!value.showInReport,
          reportTitle: value.reportTitle || '',
          // 表单字段与业务字段解耦：展示文案用「人才画像」，落库仍用 showInDensity
          showInTalentPortrait: isChoiceQuestion(value.type) ? value.showInDensity !== false : false
        }),
        onSubmit: data => {
          const next = Object.assign({}, value, data, {
            optionsCustomized: true,
            options: hasOptions(data.type) ? (data.options || []).map(item => (typeof item === 'string' ? item.trim() : '')).filter(Boolean) : [],
            showInReport: !!data.showInReport,
            reportTitle: data.showInReport ? (typeof data.reportTitle === 'string' ? data.reportTitle.trim() : '') : '',
            showInDensity: hasOptions(data.type) ? data.showInTalentPortrait !== false : false
          });
          delete next.showInTalentPortrait;
          onOk(next);
        }      }}
    >
      <QuestionFields FormInfo={FormInfo} />
    </FormModal>
  );
});

const matchPreset = (question, preset) => {
  if (question.presetId === preset.id) return true;
  const titles = [translateMessage('zh-CN', preset.titleId), translateMessage('en-US', preset.titleId)];
  return titles.includes(question.title);
};

const StepObject = createWithRemoteLoader({
  modules: ['components-core:Modal@useModal']
})(({ remoteModules, questions, onChange }) => {
  const [useModal] = remoteModules;
  const modal = useModal();
  const { formatMessage, locale } = useIntl();
  const [editing, setEditing] = useState(null);
  // 向导展示跟系统语言；落库时再按项目 language 本地化
  const presetTitles = Object.fromEntries(DEFAULT_OBJECT_PRESETS.map(item => [item.id, translateMessage(locale, item.titleId)]));
  const checkedPresets = DEFAULT_OBJECT_PRESETS.filter(item => questions.some(q => matchPreset(q, item))).map(item => item.id);
  const canDrag = questions.length > 1;
  const sortableList = useMemo(() => questions.map(item => Object.assign({}, item, { id: item.key })), [questions]);

  useEffect(() => {
    const next = localizeQuestions(questions, locale);
    const changed = next.some((item, index) => item.title !== questions[index]?.title || JSON.stringify(item.options) !== JSON.stringify(questions[index]?.options));
    if (changed) onChange(next);
  }, [locale]);

  const onPresetChange = checkedIds => {
    const keep = questions.filter(q => {
      const preset = DEFAULT_OBJECT_PRESETS.find(item => matchPreset(q, item));
      return !preset || checkedIds.includes(preset.id);
    });
    const next = [...keep];
    checkedIds.forEach(id => {
      const preset = DEFAULT_OBJECT_PRESETS.find(item => item.id === id);
      if (!preset || next.some(q => matchPreset(q, preset))) return;
      next.push(buildPresetQuestion(preset, locale));
    });
    onChange(next);
  };

  const moveQuestion = (key, toIndex) => {
    const fromIndex = questions.findIndex(item => item.key === key);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
    const next = questions.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    onChange(next);
  };

  const patchQuestion = (key, patch) => onChange(questions.map(item => (item.key === key ? Object.assign({}, item, patch) : item)));

  const openPreview = () => {
    modal({
      title: formatMessage({ id: 'questionnairePreview' }),
      width: 800,
      footer: null,
      children: <QuestionnaireView config={buildQuestionnaire(questions, translateMessage(locale, 'stepObjectInfo'))} preview={false} />
    });
  };

  return (
    <Flex vertical gap={16}>
      <Checkbox.Group className={style['object-presets']} value={checkedPresets} onChange={onPresetChange}>
        {DEFAULT_OBJECT_PRESETS.map(item => (
          <Checkbox key={item.id} value={item.id}>
            {presetTitles[item.id]}
          </Checkbox>
        ))}
      </Checkbox.Group>
      <Flex justify="space-between" align="center">
        <span className={style['section-title']}>{formatMessage({ id: 'reviewObjectInfo' })}</span>
        <Flex gap={8}>
          <Button size="small" icon={<EyeOutlined />} disabled={!questions.length} onClick={openPreview}>
            {formatMessage({ id: 'preview' })}
          </Button>
          <Button size="small" icon={<PlusOutlined />} onClick={() => setEditing(createQuestion())}>
            {formatMessage({ id: 'addQuestion' })}
          </Button>
        </Flex>
      </Flex>
      {questions.length ? (
        <ReactSortable
          tag="div"
          className={style['question-cards']}
          list={sortableList}
          setList={noop}
          handle={canDrag ? `[data-sort-handle="${QUESTION_SORT_SCOPE}"]` : undefined}
          disabled={!canDrag}
          animation={180}
          easing="cubic-bezier(0.2, 0, 0, 1)"
          forceFallback
          fallbackOnBody
          ghostClass={style['sortable-ghost']}
          chosenClass={style['sortable-chosen']}
          dragClass={style['sortable-drag']}
          onEnd={evt => {
            if (evt.oldIndex !== evt.newIndex && questions[evt.oldIndex]) {
              moveQuestion(questions[evt.oldIndex].key, evt.newIndex);
            }
          }}
        >
          {questions.map((item, index) => (
            <div key={item.key} className={style['question-card']}>
              <div className={style['question-card-head']}>
                <span>
                  {canDrag ? <HolderOutlined className={style['drag-handle']} {...getSortHandleProps(QUESTION_SORT_SCOPE)} /> : null}
                  {formatMessage({ id: 'questionN' }, { index: index + 1 })}
                  {item.required ? <span style={{ color: '#ef4444' }}> *</span> : null}
                </span>
                <Button type="text" size="small" icon={<DeleteOutlined />} onClick={() => onChange(questions.filter(q => q.key !== item.key))} />
              </div>
              <div className={style['question-card-title']}>{item.title}</div>
              {item.options.length ? (
                <div className={style['question-card-options']}>
                  {formatMessage({ id: 'optionsPrefix' })}
                  {item.options.map((label, i) => `${letter(i)}.${label}`).join('; ')}
                </div>
              ) : null}
              <div className={style['question-card-settings']}>
                <div className={style['question-card-setting-row']}>
                  <Switch
                    size="small"
                    checked={!!item.showInReport}
                    onChange={checked => patchQuestion(item.key, { showInReport: checked, reportTitle: checked ? item.reportTitle || '' : '' })}
                  />
                  <span>{formatMessage({ id: 'showInReport' })}</span>
                </div>
                {item.showInReport ? (
                  <Input
                    size="small"
                    className={style['question-card-report-title']}
                    maxLength={60}
                    allowClear
                    value={item.reportTitle || ''}
                    placeholder={item.title || formatMessage({ id: 'reportDisplayTitlePlaceholder' })}
                    onChange={event => patchQuestion(item.key, { reportTitle: event.target.value })}
                    onClick={event => event.stopPropagation()}
                  />
                ) : null}
                {isChoiceQuestion(item.type) ? (
                  <div className={style['question-card-setting-row']}>
                    <Switch
                      size="small"
                      checked={item.showInDensity !== false}
                      onChange={checked => patchQuestion(item.key, { showInDensity: checked })}
                    />
                    <span>{formatMessage({ id: 'showInTalentPortrait' })}</span>
                  </div>
                ) : null}
              </div>
              <div className={style['question-card-foot']}>
                <span className={style['grid-badge']}>{typeLabel(item.type, formatMessage)}</span>
                <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(item)}>
                  {formatMessage({ id: 'edit' })}
                </Button>
              </div>
            </div>
          ))}
        </ReactSortable>
      ) : (
        <Empty description={formatMessage({ id: 'objectInfoEmpty' })} />
      )}
      {editing ? (
        <QuestionModal
          value={editing}
          onCancel={() => setEditing(null)}
          onOk={next => {
            const exists = questions.some(q => q.key === next.key);
            onChange(exists ? questions.map(q => (q.key === next.key ? next : q)) : [...questions, next]);
            setEditing(null);
          }}
        />
      ) : null}
    </Flex>
  );
});

export default StepObject;
