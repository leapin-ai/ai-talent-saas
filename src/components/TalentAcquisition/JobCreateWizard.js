import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Checkbox, Dropdown, Flex, InputNumber, Select, Switch } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, CheckOutlined, DeleteOutlined, DownOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import dayjs from 'dayjs';
import { optionList } from './constants';
import MailTemplateEditor from './MailTemplateEditor';
import style from './style.module.scss';

const TAGS = ['urgent', 'campus', 'remote', 'backfill', 'confidential', 'growth'];
export const EXPERIENCE = [
  { value: 0, labelKey: 'eduAny' },
  { value: 1, label: '1 年+' },
  { value: 3, label: '3 年+' },
  { value: 5, label: '5 年+' },
  { value: 8, label: '8 年+' },
  { value: 10, label: '10 年+' }
];

export const experienceSelectOptions = formatMessage =>
  EXPERIENCE.map(item => ({
    value: item.value,
    label: item.labelKey ? formatMessage({ id: item.labelKey }) : item.label
  }));

// 0 表示不限；只有没填时才回落到默认 3 年
export const experienceYearsOf = value => {
  if (value === '' || value == null) {
    return 3;
  }
  const years = Number(value);
  return Number.isFinite(years) ? years : 3;
};
export const EDUCATION = [
  { value: '大专', labelKey: 'eduCollege' },
  { value: '本科', labelKey: 'eduBachelor' },
  { value: '硕士', labelKey: 'eduMaster' },
  { value: '博士', labelKey: 'eduPhd' },
  { value: '', labelKey: 'eduAny' }
];
const CRITERIA_TYPES = ['experience', 'location', 'education', 'school', 'skills', 'aiSignal'];
export const DIGESTS = ['never', 'daily', 'every_3_days', 'weekly_monday', 'monthly_first_monday'];

const ownerRecord = value => {
  if (value == null || value === '') {
    return null;
  }
  if (Array.isArray(value)) {
    return ownerRecord(value[0]);
  }
  if (typeof value === 'object') {
    return value;
  }
  return { id: value };
};

export const ownerNameOf = value => {
  const record = ownerRecord(value);
  if (!record) {
    return '';
  }
  return String(record.name || record.label || record.nickname || '').trim();
};

export const ownerEmailOf = value => {
  const record = ownerRecord(value);
  if (!record) {
    return '';
  }
  return String(record.email || record.mail || '').trim();
};

export const selectText = value => {
  if (value == null || value === '') {
    return '';
  }
  if (Array.isArray(value)) {
    return value.map(selectText).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    return String(value.name || value.label || value.cityName || value.fullName || value.address || value.title || '');
  }
  return String(value);
};

export const questionKey = item => String(item.questionDigitalId || item.id || item.questionId || '');

export const questionTitle = item => item.title || item.name || item.content || item.question || '-';

export const hasTextQuestions = questions => (questions || []).some(item => ['text', 'single', 'multiple'].includes(item.answerType));

const questionTypes = item => [].concat(item?.targetType || [], item?.dimensionTypes || []);

// 当前入选题目里实际出现的能力。没有硬能力或口语题时，对应配比不展示。
export const abilityPresence = (questions, questionIds, oralQuestionIds) => {
  const ids = (questionIds || []).map(String);
  const oralIds = new Set((oralQuestionIds || []).map(String));
  const selected = (questions || []).filter(item => !ids.length || ids.includes(questionKey(item)));
  return {
    soft: selected.some(item => questionTypes(item).includes('soft_skill')),
    hard: selected.some(item => questionTypes(item).includes('hard_skill')),
    oral: selected.some(item => oralIds.has(questionKey(item)) || questionTypes(item).includes('oral'))
  };
};

// 缺席的能力记 0，其余按原比例摊成 100
export const fitAbilityMix = (mix, presence) => {
  const keys = ['soft', 'hard', 'oral'].filter(key => presence?.[key]);
  const next = { soft: 0, hard: 0, oral: 0 };
  if (!keys.length) {
    return next;
  }
  const values = keys.map(key => Math.max(0, Number(mix?.[key]) || 0));
  const sum = values.reduce((total, value) => total + value, 0);
  if (sum <= 0) {
    const base = Math.floor(100 / keys.length);
    keys.forEach((key, index) => {
      next[key] = index === keys.length - 1 ? 100 - base * (keys.length - 1) : base;
    });
    return next;
  }
  let used = 0;
  keys.forEach((key, index) => {
    if (index === keys.length - 1) {
      next[key] = 100 - used;
      return;
    }
    next[key] = Math.round((values[index] / sum) * 100);
    used += next[key];
  });
  return next;
};

// 口语占比先固定，软硬能力再分剩下的百分比
export const mixWithOral = (mix, presence, oral) => {
  const share = presence?.oral ? Math.min(100, Math.max(0, Number(oral) || 0)) : 0;
  const restPresence = { soft: !!presence?.soft, hard: !!presence?.hard, oral: false };
  if (!restPresence.soft && !restPresence.hard) {
    return { soft: 0, hard: 0, oral: presence?.oral ? 100 : 0 };
  }
  const pair = fitAbilityMix({ soft: mix?.soft, hard: mix?.hard, oral: 0 }, restPresence);
  const remain = 100 - share;
  const base = pair.soft + pair.hard;
  const soft = restPresence.soft ? Math.round((pair.soft / base) * remain) : 0;
  return { soft, hard: restPresence.hard ? remain - soft : 0, oral: share };
};

export const skillOf = item => {
  const raw = item.skill || item.ability || item.dimension || item.softSkills || item.hardSkills;
  if (Array.isArray(raw)) {
    return raw.map(entry => entry.name || entry.title || entry).filter(Boolean)[0] || '';
  }
  return raw ? String(raw) : '';
};

const mergeStepCache = cache => {
  const data = {};
  const steps = Array.isArray(cache) ? cache : Object.values(cache || {});
  steps.forEach(step => {
    Object.assign(data, step?.formData || step?.data || {});
  });
  return data;
};

export const formatDeadline = value => {
  if (!value) {
    return null;
  }
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : String(value);
};

export const splitKeywords = value =>
  String(value || '')
    .split(/[,，、]/)
    .map(item => item.trim())
    .filter(Boolean);

export const criterionSummary = (item, formatMessage) => {
  if (item.type === 'experience') {
    return Number(item.value) ? `≥ ${item.value} ${formatMessage({ id: 'yearUnit' })}` : formatMessage({ id: 'eduAny' });
  }
  if (item.type === 'aiSignal') {
    return `${formatMessage({ id: 'criterionScore' })} ≥ ${item.value || 0}`;
  }
  if (item.type === 'education') {
    const option = EDUCATION.find(entry => entry.value === item.value);
    return option ? formatMessage({ id: option.labelKey }) : item.value || '-';
  }
  return splitKeywords(item.value).join('、') || '-';
};

export const recommendedCriteria = data => {
  const skills = splitKeywords(data.requirements).slice(0, 3);
  return [
    { id: 'experience', type: 'experience', mode: 'hard', value: experienceYearsOf(data.experience) },
    { id: 'location', type: 'location', mode: 'hard', value: [selectText(data.location), '远程'].filter(Boolean).join(', ') },
    { id: 'skills', type: 'skills', mode: 'weighted', weight: 40, value: skills.join(', ') || data.requirements || '' }
  ];
};

export const createCriterion = (type, data) => {
  const defaults = {
    experience: { mode: 'hard', value: experienceYearsOf(data.experience) },
    location: { mode: 'hard', value: selectText(data.location) },
    education: { mode: 'hard', value: data.education || '本科' },
    school: { mode: 'weighted', weight: 20, value: '' },
    skills: { mode: 'weighted', weight: 40, value: '' },
    aiSignal: { mode: 'weighted', weight: 20, value: 60 }
  };
  return { id: `${type}-${Date.now()}`, type, ...defaults[type] };
};

const JdParseButton = ({ ajax, apis, message, parsing, setParsing, useFormContext }) => {
  const { formatMessage } = useIntl();
  const { openApi, formData } = useFormContext();
  return (
    <Button
      type="primary"
      loading={parsing}
      disabled={!String(formData.jdText || '').trim()}
      onClick={async () => {
        setParsing(true);
        try {
          const { data: resData } = await ajax(Object.assign({}, apis.talentSaas.tenant.ta.parseJd, { data: { jd: formData.jdText } }));
          if (resData.code !== 0) {
            // ajax errorHandler 已提示，勿再 toast
            return;
          }
          const parsed = resData.data || {};
          const years = Number(parsed.minYears);
          openApi.setFields(
            [
              parsed.name ? { name: 'name', value: parsed.name } : null,
              parsed.department ? { name: 'department', value: parsed.department } : null,
              parsed.location ? { name: 'location', value: parsed.location } : null,
              parsed.responsibilities || parsed.summary ? { name: 'responsibilities', value: parsed.responsibilities || parsed.summary } : null,
              parsed.requirements || (Array.isArray(parsed.skills) && parsed.skills.length) ? { name: 'requirements', value: parsed.requirements || parsed.skills.join('、') } : null,
              Number.isFinite(years) && years > 0 ? { name: 'experience', value: years } : null
            ].filter(Boolean),
            { runValidate: false }
          );
        } finally {
          setParsing(false);
        }
      }}
    >
      {formatMessage({ id: 'analyzeJd' })}
    </Button>
  );
};

const CriterionValueField = ({ item, onChange }) => {
  const { formatMessage } = useIntl();
  if (item.type === 'experience') {
    return (
      <div className={style.criterionField}>
        <span>{formatMessage({ id: 'criterionMinYears' })}</span>
        <InputNumber min={0} max={40} precision={0} value={item.value} suffix={formatMessage({ id: 'yearUnit' })} onChange={value => onChange({ value: value ?? 0 })} />
      </div>
    );
  }
  if (item.type === 'aiSignal') {
    return (
      <div className={style.criterionField}>
        <span>{formatMessage({ id: 'criterionMinScore' })}</span>
        <InputNumber min={0} max={100} precision={0} value={item.value} onChange={value => onChange({ value: value ?? 0 })} />
      </div>
    );
  }
  if (item.type === 'education') {
    return (
      <div className={style.criterionField}>
        <span>{formatMessage({ id: 'criterion_education' })}</span>
        <Select value={item.value} options={EDUCATION.filter(entry => entry.value).map(entry => ({ value: entry.value, label: formatMessage({ id: entry.labelKey }) }))} onChange={value => onChange({ value })} />
      </div>
    );
  }
  return (
    <div className={`${style.criterionField} ${style.criterionFieldWide}`}>
      <span>{formatMessage({ id: item.type === 'location' ? 'location' : 'criterionKeywords' })}</span>
      <Select
        mode="tags"
        open={false}
        suffixIcon={null}
        tokenSeparators={[',', '，', '、']}
        value={splitKeywords(item.value)}
        placeholder={formatMessage({ id: item.type === 'location' ? 'criterionLocationPlaceholder' : 'criterionKeywordsPlaceholder' })}
        onChange={value => onChange({ value: value.join(', ') })}
      />
    </div>
  );
};

const CriterionItem = ({ item, expanded, onToggle, onChange, onRemove }) => {
  const { formatMessage } = useIntl();
  const hard = item.mode === 'hard';
  return (
    <div className={`${style.criterionItem} ${expanded ? style.criterionItemOpen : ''}`}>
      <div className={style.criterionHead}>
        <button type="button" className={style.criterionMain} aria-expanded={expanded} onClick={onToggle}>
          <strong>{formatMessage({ id: `criterion_${item.type}` })}</strong>
          <span className={style.criterionValue}>{criterionSummary(item, formatMessage)}</span>
          <span className={`${style.criterionMode} ${hard ? '' : style.criterionModeWeighted}`}>{hard ? formatMessage({ id: 'hardRule' }) : `${formatMessage({ id: 'weightedRule' })} · ${item.weight || 0}%`}</span>
        </button>
        <Button type="text" size="small" icon={expanded ? <DownOutlined /> : <EditOutlined />} aria-label={formatMessage({ id: 'editCriterion' })} onClick={onToggle} />
        <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={formatMessage({ id: 'deleteCriterion' })} onClick={onRemove} />
      </div>
      {expanded ? (
        <div className={style.criterionEdit}>
          <div className={style.criterionField}>
            <span>{formatMessage({ id: 'criterionMode' })}</span>
            <Select
              value={item.mode}
              options={[
                { value: 'hard', label: formatMessage({ id: 'hardRule' }) },
                { value: 'weighted', label: formatMessage({ id: 'weightedRule' }) }
              ]}
              onChange={mode => onChange({ mode, weight: mode === 'weighted' ? (item.weight ?? 20) : undefined })}
            />
          </div>
          <CriterionValueField item={item} onChange={onChange} />
          {hard ? null : (
            <div className={style.criterionField}>
              <span>{formatMessage({ id: 'criterionWeight' })}</span>
              <InputNumber min={0} max={100} precision={0} value={item.weight} suffix="%" onChange={weight => onChange({ weight: weight ?? 0 })} />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};

export const ScreeningActions = ({ passToAi, failArchive, canPassToAi = true, saving = '', onChange }) => {
  const { formatMessage } = useIntl();
  const rows = [
    { key: 'passToAi', checked: !!passToAi, disabled: !canPassToAi, label: 'screeningPassToAi', hint: canPassToAi ? 'screeningPassToAiHint' : 'screeningPassToAiOff' },
    { key: 'failArchive', checked: failArchive !== false, disabled: false, label: 'screeningFailArchive', hint: 'screeningFailArchiveHint' }
  ];
  return rows.map(item => (
    <div key={item.key} className={style.setupStage}>
      <div>
        <strong>{formatMessage({ id: item.label })}</strong>
        <span>{formatMessage({ id: item.hint })}</span>
      </div>
      <Switch checked={item.checked} disabled={item.disabled || !!saving} loading={saving === item.key} aria-label={formatMessage({ id: item.label })} onChange={checked => onChange(item.key, checked)} />
    </div>
  ));
};

export const ScreeningPanel = ({ getStepCache, useFormContext, criteria, setCriteria, setScreeningEnabled, addCriterion, jobData, skippable = true }) => {
  const { formatMessage } = useIntl();
  const { formData, openApi } = useFormContext();
  const [editing, setEditing] = useState('');
  const jdData = Object.assign({}, mergeStepCache(getStepCache?.()), formData, jobData);
  const available = CRITERIA_TYPES.filter(type => !criteria.some(item => item.type === type));
  return (
    <div className={style.wizardCard}>
      <div className={style.wizardCardHead}>
        <div>
          <h3>
            {formatMessage({ id: 'screenStandards' })} <em>{formatMessage({ id: 'optional' })}</em>
          </h3>
          <p>{formatMessage({ id: 'screenStandardsHint' })}</p>
        </div>
        <div className={style.wizardActions}>
          <Button
            onClick={() => {
              setScreeningEnabled(true);
              setCriteria(recommendedCriteria(jdData));
              setEditing('');
            }}
          >
            {formatMessage({ id: 'fillRecommended' })}
          </Button>
          {available.length ? (
            <Dropdown
              trigger={['click']}
              menu={{
                items: available.map(type => ({ key: type, label: formatMessage({ id: `criterion_${type}` }) })),
                onClick: ({ key }) => setEditing(addCriterion(key, jdData))
              }}
            >
              <Button icon={<PlusOutlined />}>{formatMessage({ id: 'addCriterion' })}</Button>
            </Dropdown>
          ) : null}
        </div>
      </div>
      {criteria.length ? (
        <div className={style.criterionList}>
          {criteria.map(item => (
            <CriterionItem
              key={item.id}
              item={item}
              expanded={editing === item.id}
              onToggle={() => setEditing(editing === item.id ? '' : item.id)}
              onChange={patch => setCriteria(current => current.map(entry => (entry.id === item.id ? Object.assign({}, entry, patch) : entry)))}
              onRemove={() => setCriteria(current => current.filter(entry => entry.id !== item.id))}
            />
          ))}
        </div>
      ) : (
        <div className={style.wizardEmpty}>
          <div>{formatMessage({ id: 'noCriteria' })}</div>
          {skippable ? (
            <Button
              onClick={() => {
                setScreeningEnabled(false);
                // 与底部「下一步」相同：提交当前步表单，由分步弹窗进入下一步
                openApi.submit();
              }}
            >
              {formatMessage({ id: 'skipScreening' })}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
};

// 配比输入框在题目区后面才挂载。同步必须放在这些输入框之后，否则 setFields 写到的值会被初始的 0 盖掉。
export const AbilityMixSync = ({ useFormContext, questions, questionIds, oralQuestionIds }) => {
  const { openApi } = useFormContext();
  const presence = abilityPresence(questions, questionIds, oralQuestionIds);
  const presenceKey = `${presence.soft ? 1 : 0}${presence.hard ? 1 : 0}${presence.oral ? 1 : 0}`;
  const oralSelected = oralQuestionIds.some(id => questionIds.includes(id));

  useEffect(() => {
    if (!questions.length) {
      return;
    }
    const fields = openApi.getFields(['abilitySoft', 'abilityHard', 'abilityOral']) || {};
    const oralMissing = oralSelected && !(Number(fields.abilityOral) > 0);
    const oral = oralSelected ? (oralMissing ? 20 : Number(fields.abilityOral)) : 0;
    const fitted = oralMissing ? mixWithOral(fields, presence, oral) : fitAbilityMix({ soft: fields.abilitySoft, hard: fields.abilityHard, oral }, presence);
    if (fitted.soft === (Number(fields.abilitySoft) || 0) && fitted.hard === (Number(fields.abilityHard) || 0) && fitted.oral === (Number(fields.abilityOral) || 0)) {
      return;
    }
    openApi.setFields(
      [
        { name: 'abilitySoft', value: fitted.soft },
        { name: 'abilityHard', value: fitted.hard },
        { name: 'abilityOral', value: fitted.oral }
      ],
      { runValidate: false }
    );
    // 输入框挂载完成后再写。只在能力种类或口语开关变化时重算。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenceKey, questions.length, oralSelected]);

  return null;
};

// 放进 FormInfo list 的说明文字，不把表单注入的属性透传到 DOM
const FormHint = ({ children }) => <div className={style.muted}>{children}</div>;

export const QuestionPanel = ({ useFormContext, orderedQuestions, setQuestionOrder, questionIds, setQuestionIds, oralQuestionIds, setOralQuestionIds, questionModelId, digitalId }) => {
  const { formatMessage } = useIntl();
  const orderedIds = orderedQuestions.map(questionKey);

  const changeOral = next => {
    setOralQuestionIds(next);
  };

  const toggleQuestion = (id, on) => {
    setQuestionIds(orderedIds.filter(entry => (entry === id ? on : questionIds.includes(entry))));
    if (!on && oralQuestionIds.includes(id)) {
      changeOral(oralQuestionIds.filter(entry => entry !== id));
    }
  };

  const moveQuestion = (index, step) => {
    const next = orderedIds.slice();
    [next[index], next[index + step]] = [next[index + step], next[index]];
    setQuestionOrder(next);
    setQuestionIds(next.filter(entry => questionIds.includes(entry)));
  };

  if (!orderedQuestions.length) {
    return questionModelId && digitalId ? <div className={style.wizardEmpty}>{formatMessage({ id: 'noModelQuestions' })}</div> : null;
  }

  return (
    <div className={style.questionList}>
      <div className={style.questionCount}>{formatMessage({ id: 'questionSelectedCount' }, { selected: questionIds.length, total: orderedQuestions.length })}</div>
      {orderedQuestions.map((item, index) => {
        const id = orderedIds[index];
        const checked = questionIds.includes(id);
        const oral = oralQuestionIds.includes(id);
        const isLastChecked = checked && questionIds.length === 1;
        const skill = skillOf(item);
        const targetType = item.targetType || [];
        const ability = targetType.includes('hard_skill') ? 'hard' : targetType.includes('soft_skill') ? 'soft' : null;
        return (
          <div key={id || index} className={`${style.questionPick} ${checked ? '' : style.questionPickOff}`}>
            <span title={isLastChecked ? formatMessage({ id: 'questionKeepOne' }) : undefined}>
              <Checkbox checked={checked} disabled={isLastChecked} aria-label={formatMessage({ id: 'questionInclude' })} onChange={event => toggleQuestion(id, event.target.checked)} />
            </span>
            <span className={style.questionIndex}>{checked ? questionIds.indexOf(id) + 1 : '–'}</span>
            <div className={style.questionBody}>
              <div className={style.questionTitle}>{questionTitle(item)}</div>
              <div className={style.questionTags}>
                {ability ? <span className={ability === 'hard' ? style.abilityHard : style.abilitySoft}>{formatMessage({ id: ability === 'hard' ? 'hardAbility' : 'softAbility' })}</span> : null}
                {skill ? <span className={style.modelSkillTag}>{skill}</span> : null}
                <button
                  type="button"
                  role="switch"
                  aria-checked={oral}
                  className={`${style.oralToggle} ${oral ? style.oralToggleOn : ''}`}
                  title={formatMessage({ id: 'oralScoreHint' })}
                  disabled={!checked}
                  onClick={() => changeOral(oral ? oralQuestionIds.filter(entry => entry !== id) : oralQuestionIds.concat(id))}
                >
                  {oral ? <CheckOutlined /> : <PlusOutlined />}
                  {formatMessage({ id: 'oralScoreToggle' })}
                </button>
              </div>
            </div>
            <div className={style.questionActions}>
              <Button type="text" size="small" icon={<ArrowUpOutlined />} aria-label={formatMessage({ id: 'moveUp' })} disabled={!checked || index === 0} onClick={() => moveQuestion(index, -1)} />
              <Button type="text" size="small" icon={<ArrowDownOutlined />} aria-label={formatMessage({ id: 'moveDown' })} disabled={!checked || index === orderedQuestions.length - 1} onClick={() => moveQuestion(index, 1)} />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const OwnerSelect = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-admin:Tenant@TenantUserSelect']
})(({ remoteModules, ...props }) => {
  const [FormInfo, TenantUserSelect] = remoteModules;
  const render = FormInfo.hooks.useOnChange(
    Object.assign(
      {
        single: true,
        isPopup: false,
        userStatus: 'open',
        allowClear: true
      },
      props
    )
  );
  // Input 默认 object-output-value 会把值收成纯 id，这里保留 { id, name } 以便写入 ownerName
  return render(TenantUserSelect.Input.Field);
});

const StepBridge = ({ currentStep, onStepChange, getStepCache, useFormContext, bridgeRef, onStep }) => {
  const { openApi } = useFormContext();
  bridgeRef.current = { openApi, currentStep, onStepChange, getStepCache };
  useEffect(() => {
    onStep(currentStep);
  }, [currentStep, onStep]);
  return null;
};

const LaterStagesFields = ({ FormSwitch }) => {
  const { formatMessage } = useIntl();
  const rows = [
    { name: 'offerEnabled', label: 'offer', hint: 'offerStageHint' },
    { name: 'hiredEnabled', label: 'hired', hint: 'hiredStageHint' }
  ];
  return (
    <div className={style.wizardCard}>
      <div className={style.wizardCardHead}>
        <div>
          <h3>{formatMessage({ id: 'laterStages' })}</h3>
          <p>{formatMessage({ id: 'laterStagesHint' })}</p>
        </div>
      </div>
      {rows.map(item => (
        <div key={item.name} className={style.setupStage}>
          <div>
            <strong>{formatMessage({ id: item.label })}</strong>
            <span>{formatMessage({ id: item.hint })}</span>
          </div>
          <FormSwitch name={item.name} />
        </div>
      ))}
    </div>
  );
};

const JobCreateWizard = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo', 'components-core:Modal']
})(({ remoteModules, open, onClose, onCreated }) => {
  const [usePreset, FormInfo, Modal] = remoteModules;
  const { FormStepModal, useFormContext } = FormInfo;
  const { Input: FormInput, TextArea, Select: FormSelect, DatePicker, Switch: FormSwitch, InputNumber: FormInputNumber, RadioGroup, CheckboxGroup, FunctionSelect, AddressSelect } = FormInfo.fields;
  const { ajax, apis } = usePreset();
  const { formatMessage } = useIntl();
  const { message } = App.useApp();
  const { data: models } = useFetch(open ? Object.assign({}, apis.talentSaas.tenant.ta.modelList, { params: { perPage: 100 } }) : { auto: false });
  const { data: digitals } = useFetch(open ? apis.talentSaas.tenant.ta.digitalList : { auto: false });
  const [jdOpen, setJdOpen] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [screeningEnabled, setScreeningEnabled] = useState(true);
  const [criteria, setCriteria] = useState([]);
  const [passToAi, setPassToAi] = useState(false);
  const [failArchive, setFailArchive] = useState(true);
  const [questionModelId, setQuestionModelId] = useState('');
  const [digitalId, setDigitalId] = useState('');
  const [questionOrder, setQuestionOrder] = useState([]);
  const [questionIds, setQuestionIds] = useState([]);
  const [oralQuestionIds, setOralQuestionIds] = useState([]);
  const collectedRef = useRef({});
  const bridgeRef = useRef(null);
  const draftIdRef = useRef(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [savingDraft, setSavingDraft] = useState(false);

  const modelOptions = optionList(models);
  const digitalOptions = (digitals?.pageData || digitals?.list || []).map(item => ({
    value: String(item.digitalId || item.digital?.id || item.id),
    label: item.digital?.name || item.name || item.title || String(item.digitalId || item.id)
  }));
  const { data: modelDetail } = useFetch(open && questionModelId && digitalId ? Object.assign({}, apis.talentSaas.tenant.ta.modelDetail, { params: { id: questionModelId, digitalId } }) : { auto: false });
  const questions = useMemo(() => modelDetail?.questions || [], [modelDetail]);

  useEffect(() => {
    if (!open) {
      setJdOpen(false);
      setScreeningEnabled(true);
      setCriteria([]);
      setQuestionModelId('');
      setDigitalId('');
      setQuestionOrder([]);
      setQuestionIds([]);
      setOralQuestionIds([]);
      collectedRef.current = {};
      bridgeRef.current = null;
      draftIdRef.current = null;
      setCurrentStep(0);
      setSavingDraft(false);
    }
  }, [open]);

  useEffect(() => {
    if (open && !digitalId && digitalOptions[0]) {
      setDigitalId(digitalOptions[0].value);
    }
  }, [open, digitalId, digitalOptions]);

  useEffect(() => {
    if (!questions.length) {
      return;
    }
    setQuestionIds(current => (current.length ? current : questions.map(questionKey).filter(Boolean)));
  }, [questions]);

  const initialData = useMemo(
    () => ({
      department: undefined,
      location: undefined,
      deadline: dayjs().add(30, 'day').format('YYYY-MM-DD'),
      experience: 3,
      education: '本科',
      tags: [],
      answerOrder: 'video',
      abilitySoft: 50,
      abilityHard: 50,
      abilityOral: 0,
      digestFrequency: 'daily',
      autoSendPersonalReport: true,
      offerEnabled: true,
      hiredEnabled: true
    }),
    []
  );

  const payloadOf = data => {
    const activeCriteria = screeningEnabled ? criteria : [];
    const experienceRule = activeCriteria.find(item => item.type === 'experience');
    const educationRule = activeCriteria.find(item => item.type === 'education');
    const skillRule = activeCriteria.find(item => item.type === 'skills');
    const keywords = splitKeywords(skillRule?.value);
    const oralIds = oralQuestionIds.filter(id => questionIds.includes(id));
    const mix = fitAbilityMix({ soft: data.abilitySoft, hard: data.abilityHard, oral: data.abilityOral }, abilityPresence(questions, questionIds, oralIds));
    return {
      name: data.name,
      department: selectText(data.department),
      location: selectText(data.location),
      ownerName: ownerNameOf(data.ownerName),
      ownerEmail: ownerEmailOf(data.ownerName) || data.ownerEmail || '',
      jd: [data.jdText, data.responsibilities, data.requirements].filter(Boolean).join('\n\n'),
      deadline: formatDeadline(data.deadline),
      profile: {
        responsibilities: data.responsibilities,
        requirements: data.requirements,
        tags: data.tags || [],
        experience: data.experience,
        education: data.education,
        rawJd: data.jdText
      },
      pipelineConfig: {
        screening: !!screeningEnabled && activeCriteria.length > 0,
        aiInterview: true,
        interview: true,
        offer: data.offerEnabled !== false,
        hired: data.hiredEnabled !== false
      },
      screeningRules: {
        enabled: !!screeningEnabled && activeCriteria.length > 0,
        minYears: Number(experienceRule ? experienceRule.value : data.experience) || 0,
        requiredKeywords: keywords,
        education: educationRule?.value || data.education || '',
        passToAi: !!passToAi && activeCriteria.length > 0,
        failArchive: failArchive !== false,
        criteria: activeCriteria
      },
      aiInterview: {
        questionModelId: data.questionModelId || questionModelId,
        digitalId: data.digitalId || digitalId,
        language: 'zh-CN',
        answerOrder: data.answerOrder === 'questionnaire' ? 'video_first' : 'video',
        abilityMix: mix,
        autoSendPersonalReport: data.autoSendPersonalReport !== false,
        ownerDigest: (data.digestFrequency || 'daily') !== 'never',
        digestFrequency: data.digestFrequency || 'daily',
        questionIds,
        oralQuestionIds: oralIds
      },
      humanInterview: {
        enabled: true,
        subject: data.humanSubject,
        html: data.humanHtml
      },
      offerHired: {
        offerEnabled: data.offerEnabled !== false,
        hiredEnabled: data.hiredEnabled !== false
      }
    };
  };

  const snapshotStep = () => {
    const bridge = bridgeRef.current;
    const live = bridge?.openApi?.getFormData?.() || {};
    const cache = bridge?.getStepCache?.();
    const step = bridge?.currentStep;
    if (cache && step != null) {
      if (!cache[step]) {
        cache[step] = {};
      }
      cache[step].formData = Object.assign({}, live);
    }
    const merged = Object.assign({}, collectedRef.current, mergeStepCache(cache), live);
    collectedRef.current = merged;
    return merged;
  };

  const persistJob = async (data, activate, { close = true } = {}) => {
    if (!String(data.name || '').trim() || !ownerNameOf(data.ownerName)) {
      message.error(formatMessage({ id: 'createNeedNameOwner' }));
      return false;
    }
    const payload = payloadOf(data);
    let job;
    if (draftIdRef.current) {
      const { data: saved } = await ajax(Object.assign({}, apis.talentSaas.tenant.ta.jobSave, { data: Object.assign({ id: draftIdRef.current }, payload) }));
      if (saved.code !== 0) {
        // ajax errorHandler 已提示，勿再 toast
        return false;
      }
      job = saved.data;
    } else {
      const { data: created } = await ajax(Object.assign({}, apis.talentSaas.tenant.ta.jobCreate, { data: payload }));
      if (created.code !== 0) {
        // ajax errorHandler 已提示，勿再 toast
        return false;
      }
      job = created.data;
      draftIdRef.current = job.id;
    }
    if (activate) {
      if (!(data.questionModelId || questionModelId) || !(data.digitalId || digitalId)) {
        message.error(formatMessage({ id: 'createNeedInterview' }));
        onCreated?.(job, { activate: false });
        onClose?.();
        return false;
      }
      const { data: opened } = await ajax(Object.assign({}, apis.talentSaas.tenant.ta.jobActivate, { data: { id: job.id } }));
      if (opened.code !== 0) {
        // ajax errorHandler 已提示，勿再 toast
        onCreated?.(job, { activate: false });
        onClose?.();
        return false;
      }
      job = opened.data || job;
    }
    message.success(formatMessage({ id: activate || close ? 'save' : 'saved' }));
    onCreated?.(job, { activate });
    if (close) {
      onClose?.();
    }
    return true;
  };

  const addCriterion = (type, data) => {
    const next = createCriterion(type, data);
    setScreeningEnabled(true);
    setCriteria(current => current.concat([next]));
    return next.id;
  };

  const orderedQuestions = useMemo(() => {
    const map = new Map(questions.map(item => [questionKey(item), item]));
    const moved = questionOrder.map(id => map.get(id)).filter(Boolean);
    return moved.concat(questions.filter(item => !questionOrder.includes(questionKey(item))));
  }, [questionOrder, questions]);

  const saveDraft = async () => {
    const data = snapshotStep();
    setSavingDraft(true);
    try {
      await persistJob(data, false, { close: false });
    } finally {
      setSavingDraft(false);
    }
  };

  const goPrev = () => {
    snapshotStep();
    const bridge = bridgeRef.current;
    if (bridge?.currentStep > 0) {
      bridge.onStepChange(bridge.currentStep - 1);
    }
  };

  // 各步 children 必须用函数：直接传 JSX 会被 FormStepModal 深拷贝，父组件一更新当前步就重新挂载，已填内容丢失
  return (
    <FormStepModal
      open={open}
      size="large"
      title={formatMessage({ id: 'newJob' })}
      nextText={formatMessage({ id: 'next' })}
      completeText={formatMessage({ id: 'createAndOpen' })}
      autoClose={false}
      onClose={onClose}
      renderModal={host => (
        <Modal
          open={host.open}
          title={host.title}
          size={host.size || 'large'}
          onClose={host.onCancel}
          footerButtons={[]}
          bodyScroll
          modalRender={host.modalRender}
          footer={
            <div className={style.wizardFooter}>
              <Button loading={savingDraft} onClick={saveDraft}>
                {formatMessage({ id: 'saveDraft' })}
              </Button>
              <Flex gap={8} align="center">
                {currentStep > 0 ? <Button onClick={goPrev}>{formatMessage({ id: 'prevStep' })}</Button> : null}
                {typeof host.footer === 'function' ? host.footer() : host.footer}
              </Flex>
            </div>
          }
        >
          {host.children}
        </Modal>
      )}
      onComplete={async cache => {
        await persistJob(Object.assign({}, collectedRef.current, mergeStepCache(cache), snapshotStep()), true);
        return false;
      }}
      items={[
        {
          title: formatMessage({ id: 'createStep_jd' }),
          formProps: {
            data: initialData,
            onSubmit: data => {
              collectedRef.current = Object.assign({}, collectedRef.current, data);
            }
          },
          children: step => (
            <Flex vertical gap={16}>
              <StepBridge {...step} useFormContext={useFormContext} bridgeRef={bridgeRef} onStep={setCurrentStep} />
              <div className={style.wizardHint}>{formatMessage({ id: 'createStepJdHint' })}</div>
              <FormInfo
                title={
                  <span>
                    {formatMessage({ id: 'fillFromJd' })} <em>{formatMessage({ id: 'optional' })}</em>
                  </span>
                }
                column={1}
                extra={
                  <Button type="link" onClick={() => setJdOpen(value => !value)}>
                    {formatMessage({ id: jdOpen ? 'collapseJd' : 'pasteJd' })}
                  </Button>
                }
                list={jdOpen ? [<TextArea key="jdText" name="jdText" label={formatMessage({ id: 'pasteJdText' })} block />] : []}
              />
              {jdOpen ? <JdParseButton ajax={ajax} apis={apis} message={message} parsing={parsing} setParsing={setParsing} useFormContext={useFormContext} /> : null}
              <FormInfo
                title={formatMessage({ id: 'jobSection' })}
                column={2}
                list={[
                  <FormInput name="name" label={formatMessage({ id: 'name' })} rule="REQ" placeholder={formatMessage({ id: 'namePlaceholder' })} block />,
                  <FunctionSelect name="department" label={formatMessage({ id: 'jobFunction' })} single isPopup={false} />,
                  <AddressSelect name="location" label={formatMessage({ id: 'location' })} single />,
                  <TextArea name="responsibilities" label={formatMessage({ id: 'responsibilitiesOnly' })} placeholder={formatMessage({ id: 'responsibilitiesPlaceholder' })} block />
                ]}
              />
              <FormInfo
                title={formatMessage({ id: 'hiringPlan' })}
                column={2}
                list={[
                  <OwnerSelect name="ownerName" label={formatMessage({ id: 'owner' })} rule="REQ" placeholder={formatMessage({ id: 'ownerPlaceholder' })} />,
                  <DatePicker name="deadline" label={formatMessage({ id: 'projectDeadline' })} interceptor="date-string" />,
                  <CheckboxGroup name="tags" label={formatMessage({ id: 'tags' })} block options={TAGS.map(tag => ({ value: tag, label: formatMessage({ id: `tag_${tag}` }) }))} />
                ]}
              />
              <FormInfo
                title={formatMessage({ id: 'requirementsSection' })}
                column={2}
                list={[
                  <FormSelect name="experience" label={formatMessage({ id: 'experienceYears' })} options={experienceSelectOptions(formatMessage)} />,
                  <FormSelect name="education" label={formatMessage({ id: 'educationShort' })} options={EDUCATION.map(item => ({ value: item.value, label: formatMessage({ id: item.labelKey }) }))} />,
                  <TextArea name="requirements" label={formatMessage({ id: 'requirementsOnly' })} placeholder={formatMessage({ id: 'requirementsPlaceholder' })} block />
                ]}
              />
            </Flex>
          )
        },
        {
          title: formatMessage({ id: 'createStep_screening' }),
          formProps: {
            data: {},
            onSubmit: data => {
              collectedRef.current = Object.assign({}, collectedRef.current, data);
            }
          },
          children: step => (
            <Flex vertical gap={16}>
              <StepBridge {...step} useFormContext={useFormContext} bridgeRef={bridgeRef} onStep={setCurrentStep} />
              <div className={style.wizardHint}>{formatMessage({ id: 'createStepScreenHint' })}</div>
              <ScreeningPanel getStepCache={step.getStepCache} useFormContext={useFormContext} criteria={criteria} setCriteria={setCriteria} setScreeningEnabled={setScreeningEnabled} addCriterion={addCriterion} />
              {criteria.length ? (
                <div className={style.wizardCard}>
                  <div className={style.wizardCardHead}>
                    <div>
                      <h3>{formatMessage({ id: 'screeningActions' })}</h3>
                      <p>{formatMessage({ id: 'screeningActionsHint' })}</p>
                    </div>
                  </div>
                  <ScreeningActions
                    passToAi={passToAi}
                    failArchive={failArchive}
                    onChange={(key, checked) => {
                      if (key === 'passToAi') setPassToAi(checked);
                      if (key === 'failArchive') setFailArchive(checked);
                    }}
                  />
                </div>
              ) : null}
            </Flex>
          )
        },
        {
          title: formatMessage({ id: 'createStep_ai' }),
          formProps: {
            data: Object.assign({}, initialData, { questionModelId, digitalId }),
            onSubmit: data => {
              collectedRef.current = Object.assign({}, collectedRef.current, data);
            }
          },
          children: step => (
            <Flex vertical gap={16}>
              <StepBridge {...step} useFormContext={useFormContext} bridgeRef={bridgeRef} onStep={setCurrentStep} />
              <div className={style.wizardHint}>{formatMessage({ id: 'createStepAiHint' })}</div>
              <FormInfo
                title={formatMessage({ id: 'aiVideoInterview' })}
                column={2}
                list={[
                  <FormSelect
                    name="questionModelId"
                    label={formatMessage({ id: 'pickInterviewModel' })}
                    options={modelOptions}
                    onChange={value => {
                      setQuestionModelId(value);
                      setQuestionOrder([]);
                      setQuestionIds([]);
                      setOralQuestionIds([]);
                    }}
                  />,
                  questionModelId ? (
                    <FormSelect
                      name="digitalId"
                      label={formatMessage({ id: 'digital' })}
                      options={digitalOptions}
                      onChange={value => {
                        setDigitalId(value);
                        setQuestionOrder([]);
                        setQuestionIds([]);
                        setOralQuestionIds([]);
                      }}
                    />
                  ) : null
                ].filter(Boolean)}
              />
              <QuestionPanel
                useFormContext={useFormContext}
                orderedQuestions={orderedQuestions}
                setQuestionOrder={setQuestionOrder}
                questionIds={questionIds}
                setQuestionIds={setQuestionIds}
                oralQuestionIds={oralQuestionIds}
                setOralQuestionIds={setOralQuestionIds}
                questionModelId={questionModelId}
                digitalId={digitalId}
              />
              <FormInfo title={formatMessage({ id: 'textQuestionnaire' })} column={1} list={[<FormHint key="questionnaireDeferred">{formatMessage({ id: 'questionnaireDeferred' })}</FormHint>]} />
              <FormInfo
                title={formatMessage({ id: 'interviewSettings' })}
                column={2}
                list={[
                  hasTextQuestions(questions.filter(item => questionIds.includes(questionKey(item)))) ? (
                    <RadioGroup
                      name="answerOrder"
                      label={formatMessage({ id: 'answerOrder' })}
                      block
                      options={[
                        { value: 'video', label: formatMessage({ id: 'answerVideoFirstLabel' }) },
                        { value: 'questionnaire', label: formatMessage({ id: 'answerQuizFirst' }) }
                      ]}
                    />
                  ) : null,
                  abilityPresence(questions, questionIds, oralQuestionIds).soft ? <FormInputNumber name="abilitySoft" label={formatMessage({ id: 'abilitySoft' })} min={0} max={100} /> : null,
                  abilityPresence(questions, questionIds, oralQuestionIds).hard ? <FormInputNumber name="abilityHard" label={formatMessage({ id: 'abilityHard' })} min={0} max={100} /> : null,
                  abilityPresence(questions, questionIds, oralQuestionIds).oral ? <FormInputNumber name="abilityOral" label={formatMessage({ id: 'abilityOral' })} min={0} max={100} /> : null
                ].filter(Boolean)}
              />
              <AbilityMixSync useFormContext={useFormContext} questions={questions} questionIds={questionIds} oralQuestionIds={oralQuestionIds} />
              <FormInfo
                title={formatMessage({ id: 'reportNotify' })}
                column={2}
                list={[
                  <FormSelect name="digestFrequency" label={formatMessage({ id: 'ownerDigest' })} options={DIGESTS.map(value => ({ value, label: formatMessage({ id: `digest_${value}` }) }))} />,
                  <FormSwitch name="autoSendPersonalReport" label={formatMessage({ id: 'candidateReport' })} />
                ]}
              />
            </Flex>
          )
        },
        {
          title: formatMessage({ id: 'createStep_process' }),
          formProps: {
            data: initialData,
            onSubmit: data => {
              collectedRef.current = Object.assign({}, collectedRef.current, data);
            }
          },
          children: step => (
            <Flex vertical gap={16}>
              <StepBridge {...step} useFormContext={useFormContext} bridgeRef={bridgeRef} onStep={setCurrentStep} />
              <div className={style.wizardHint}>{formatMessage({ id: 'createStepProcessHint' })}</div>
              <FormInfo title={formatMessage({ id: 'humanTemplate' })} column={1} list={[]} />
              <MailTemplateEditor language="zh-CN" jobName={mergeStepCache(step.getStepCache?.()).name} />
              <LaterStagesFields FormSwitch={FormSwitch} />
            </Flex>
          )
        }
      ]}
    />
  );
});

export default JobCreateWizard;
