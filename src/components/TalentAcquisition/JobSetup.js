import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Flex, Input, Popover, QRCode, Space, Switch } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { useFetch } from '@kne/react-fetch';
import MailTemplateEditor from './MailTemplateEditor';
import InterviewPreview from './InterviewPreview';
import { applyAiInterviewRemote } from '../../preset';
import { jobStatusText, optionList, screeningActionsOf } from './constants';
import {
  DIGESTS,
  EDUCATION,
  experienceSelectOptions,
  OwnerSelect,
  QuestionPanel,
  ScreeningActions,
  ScreeningPanel,
  createCriterion,
  criterionSummary,
  formatDeadline,
  ownerEmailOf,
  ownerNameOf,
  AbilityMixSync,
  abilityPresence,
  fitAbilityMix,
  hasTextQuestions,
  questionKey,
  questionTitle,
  selectText,
  skillOf,
  splitKeywords
} from './JobCreateWizard';
import style from './style.module.scss';

const ABILITIES = [
  { key: 'soft', labelKey: 'softAbility', className: 'mixSoft' },
  { key: 'hard', labelKey: 'hardAbility', className: 'mixHard' },
  { key: 'oral', labelKey: 'oralSkill', className: 'mixOral' }
];

const digitalOptionList = digitals =>
  (digitals?.pageData || digitals?.list || []).map(item => ({
    value: String(item.digitalId || item.digital?.id || item.id),
    label: item.digital?.name || item.name || item.title || String(item.digitalId || item.id)
  }));

const profileOf = job => ({
  responsibilities: job.profile?.responsibilities || (job.profile?.requirements ? '' : job.jd) || '',
  requirements: job.profile?.requirements || '',
  experience: Number(job.profile?.experience ?? job.screeningRules?.minYears) || 0,
  education: job.profile?.education ?? job.screeningRules?.education ?? ''
});

// 后端实际按 minYears / education / requiredKeywords 过滤，没有对应标准时也要列出来，避免有规则生效却看不到
const criteriaOf = job => {
  const rules = job.screeningRules || {};
  if (job.pipelineConfig?.screening === false || rules.enabled === false) {
    return [];
  }
  const criteria = (rules.criteria || []).slice();
  const has = type => criteria.some(item => item.type === type);
  if (!has('experience') && Number(rules.minYears) > 0) {
    criteria.push({ id: 'experience', type: 'experience', mode: 'hard', value: Number(rules.minYears) });
  }
  if (!has('education') && rules.education) {
    criteria.push({ id: 'education', type: 'education', mode: 'hard', value: rules.education });
  }
  if (!has('skills') && rules.requiredKeywords?.length) {
    criteria.push({ id: 'skills', type: 'skills', mode: 'weighted', weight: 40, value: rules.requiredKeywords.join(', ') });
  }
  return criteria;
};

const digestOf = ai => ai?.digestFrequency || (ai?.ownerDigest ? 'daily' : 'never');

const Section = ({ title, hint, locked, onEdit, extra, children }) => {
  const { formatMessage } = useIntl();
  return (
    <section className={style.panel}>
      <div className={style.setupHead}>
        <h3 className={style.panelTitle}>{title}</h3>
        {extra || onEdit ? (
          <div className={style.setupActions}>
            {extra}
            {onEdit ? (
              <Button size="small" icon={<EditOutlined />} onClick={onEdit}>
                {formatMessage({ id: 'edit' })}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className={style.setupHint}>{hint}</p>
      {locked ? <p className={style.setupHint}>{locked}</p> : null}
      {children}
    </section>
  );
};

const ProfileSummary = ({ job }) => {
  const { formatMessage } = useIntl();
  const profile = profileOf(job);
  const education = EDUCATION.find(item => item.value === profile.education);
  const facts = [
    ['jobFunction', job.department],
    ['location', job.location],
    ['owner', job.ownerName],
    ['status', jobStatusText(formatMessage, job.status)],
    ['experienceYears', profile.experience ? `${profile.experience} ${formatMessage({ id: 'yearUnit' })}+` : formatMessage({ id: 'eduAny' })],
    ['educationShort', education ? formatMessage({ id: education.labelKey }) : profile.education],
    ['updatedAt', formatDeadline(job.updatedAt)],
    ['deadline', formatDeadline(job.deadline)]
  ];
  return (
    <>
      <div className={style.setupGrid}>
        {facts.map(([label, value]) => (
          <div key={label}>
            <div className={style.factLabel}>{formatMessage({ id: label })}</div>
            <div className={style.factValue}>{value || '-'}</div>
          </div>
        ))}
      </div>
      {['responsibilities', 'requirements'].map(key => (
        <div key={key} className={style.setupText}>
          <div className={style.factLabel}>{formatMessage({ id: `${key}Only` })}</div>
          <div>{profile[key] || '-'}</div>
        </div>
      ))}
    </>
  );
};

const AbilityMix = ({ mix, presence }) => {
  const { formatMessage } = useIntl();
  const items = presence ? ABILITIES.filter(item => presence[item.key]) : ABILITIES;
  const shown = presence ? fitAbilityMix(mix, presence) : mix;
  return (
    <div>
      <div className={style.mixBar}>
        {items.map(item => (
          <span key={item.key} className={style[item.className]} style={{ flexGrow: Number(shown?.[item.key]) || 0 }} />
        ))}
      </div>
      <div className={style.mixLegend}>
        {items.map(item => (
          <span key={item.key} className={Number(shown?.[item.key]) ? '' : style.mixOff}>
            <i className={style[item.className]} />
            {formatMessage({ id: item.labelKey })} <strong>{Number(shown?.[item.key]) || 0}%</strong>
          </span>
        ))}
      </div>
    </div>
  );
};

const InterviewSummary = ({ ai, questions, modelOptions, digitalOptions }) => {
  const { formatMessage } = useIntl();
  if (!ai?.questionModelId) {
    return <div className={style.empty}>{formatMessage({ id: 'aiInterviewEmpty' })}</div>;
  }
  const labelOf = (options, value) => options.find(item => item.value === String(value))?.label || '-';
  const facts = [
    ['aiVideoInterview', labelOf(modelOptions, ai.questionModelId)],
    ['digital', labelOf(digitalOptions, ai.digitalId)],
    ['answerOrder', formatMessage({ id: ai.answerOrder === 'video_first' ? 'answerQuizFirst' : 'answerVideoFirstLabel' })],
    ['digestShort', formatMessage({ id: `digest_${digestOf(ai)}` })],
    ['candidateReport', formatMessage({ id: ai.autoSendPersonalReport ? 'switchOn' : 'switchOff' })]
  ];
  const selectedIds = (ai.questionIds || []).map(String);
  const oralIds = (ai.oralQuestionIds || []).map(String);
  const selected = selectedIds.length ? selectedIds.map(id => questions.find(item => questionKey(item) === id)).filter(Boolean) : questions;
  return (
    <Flex vertical gap={14}>
      <div className={style.factPills}>
        {facts.map(([label, value]) => (
          <span key={label}>
            {formatMessage({ id: label })} <strong>{value}</strong>
          </span>
        ))}
      </div>
      <div>
        <h4 className={style.setupSubTitle}>{formatMessage({ id: 'abilityMix' })}</h4>
        <AbilityMix mix={ai.abilityMix} presence={abilityPresence(selected, selectedIds, oralIds)} />
      </div>
      {selected.length ? (
        <div>
          <h4 className={style.setupSubTitle}>
            {formatMessage({ id: 'aiVideoInterview' })} · {formatMessage({ id: 'questionCount' }, { count: selected.length })}
          </h4>
          <div className={style.setupQuestions}>
            {selected.map((item, index) => {
              const targetType = item.targetType || [];
              const ability = targetType.includes('hard_skill') ? 'hard' : targetType.includes('soft_skill') ? 'soft' : null;
              const skill = skillOf(item);
              const oral = oralIds.includes(questionKey(item)) || targetType.includes('oral');
              return (
                <div key={questionKey(item) || index} className={style.setupQuestion}>
                  <span className={style.questionIndex}>{index + 1}</span>
                  <div className={style.questionBody}>
                    <div className={style.questionTitle}>{questionTitle(item)}</div>
                    {ability || skill || oral ? (
                      <div className={style.questionTags}>
                        {ability ? <span className={ability === 'hard' ? style.abilityHard : style.abilitySoft}>{formatMessage({ id: ability === 'hard' ? 'hardAbility' : 'softAbility' })}</span> : null}
                        {skill ? <span className={style.modelSkillTag}>{skill}</span> : null}
                        {oral ? <span className={style.modelOralTag}>{formatMessage({ id: 'oralScoreToggle' })}</span> : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </Flex>
  );
};

const ScreeningSummary = ({ criteria }) => {
  const { formatMessage } = useIntl();
  if (!criteria.length) {
    return <div className={style.empty}>{formatMessage({ id: 'screeningEmpty' })}</div>;
  }
  return criteria.map(item => (
    <div key={item.id} className={style.setupRule}>
      <strong>{formatMessage({ id: `criterion_${item.type}` })}</strong>
      <span>{criterionSummary(item, formatMessage)}</span>
      <em className={item.mode === 'hard' ? style.setupRuleHard : ''}>{item.mode === 'hard' ? formatMessage({ id: 'hardRule' }) : `${formatMessage({ id: 'weightedRule' })} · ${item.weight || 0}%`}</em>
    </div>
  ));
};

const ProfileFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules }) => {
  const [FormInfo] = remoteModules;
  const { Input: FormInput, TextArea, Select, DatePicker, FunctionSelect, AddressSelect } = FormInfo.fields;
  const { formatMessage } = useIntl();
  return (
    <FormInfo
      column={2}
      list={[
        <FormInput name="name" label={formatMessage({ id: 'name' })} rule="REQ LEN-0-100" block />,
        <FunctionSelect name="department" label={formatMessage({ id: 'jobFunction' })} single isPopup={false} />,
        <AddressSelect name="location" label={formatMessage({ id: 'location' })} single />,
        <OwnerSelect name="ownerName" label={formatMessage({ id: 'owner' })} rule="REQ" placeholder={formatMessage({ id: 'ownerPlaceholder' })} />,
        <DatePicker name="deadline" label={formatMessage({ id: 'deadline' })} interceptor="date-string" />,
        <Select name="experience" label={formatMessage({ id: 'experienceYears' })} options={experienceSelectOptions(formatMessage)} />,
        <Select name="education" label={formatMessage({ id: 'educationShort' })} options={EDUCATION.map(item => ({ value: item.value, label: formatMessage({ id: item.labelKey }) }))} />,
        <TextArea name="responsibilities" label={formatMessage({ id: 'responsibilitiesOnly' })} block />,
        <TextArea name="requirements" label={formatMessage({ id: 'requirementsOnly' })} block />
      ]}
    />
  );
});

const ScreeningFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo']
})(({ remoteModules, initial, jobData, onChange }) => {
  const [FormInfo] = remoteModules;
  const [criteria, setCriteria] = useState(initial);
  useEffect(() => {
    onChange(criteria);
  }, [criteria, onChange]);
  return (
    <ScreeningPanel
      useFormContext={FormInfo.useFormContext}
      criteria={criteria}
      setCriteria={setCriteria}
      setScreeningEnabled={() => {}}
      jobData={jobData}
      skippable={false}
      addCriterion={(type, data) => {
        const next = createCriterion(type, data);
        setCriteria(current => current.concat([next]));
        return next.id;
      }}
    />
  );
});

const InterviewFields = createWithRemoteLoader({
  modules: ['components-core:FormInfo', 'components-core:Global@usePreset']
})(({ remoteModules, ai, modelOptions, digitalOptions, onChange }) => {
  const [FormInfo, usePreset] = remoteModules;
  const { Select, Switch: FormSwitch, InputNumber, RadioGroup } = FormInfo.fields;
  const { apis } = usePreset();
  const { formatMessage } = useIntl();
  const [questionModelId, setQuestionModelId] = useState(String(ai?.questionModelId || ''));
  const [digitalId, setDigitalId] = useState(String(ai?.digitalId || ''));
  const [questionOrder, setQuestionOrder] = useState((ai?.questionIds || []).map(String));
  const [questionIds, setQuestionIds] = useState((ai?.questionIds || []).map(String));
  const [oralQuestionIds, setOralQuestionIds] = useState((ai?.oralQuestionIds || []).map(String));
  const { data: modelDetail } = useFetch(questionModelId && digitalId ? Object.assign({}, apis.talentSaas.tenant.ta.modelDetail, { params: { id: questionModelId, digitalId } }) : { auto: false });
  const questions = useMemo(() => modelDetail?.questions || [], [modelDetail]);

  useEffect(() => {
    if (questions.length) {
      setQuestionIds(current => (current.length ? current : questions.map(questionKey).filter(Boolean)));
    }
  }, [questions]);

  const selectedQuestions = useMemo(() => questions.filter(item => questionIds.includes(questionKey(item))), [questions, questionIds]);
  const presence = useMemo(() => abilityPresence(selectedQuestions, questionIds, oralQuestionIds), [selectedQuestions, questionIds, oralQuestionIds]);

  useEffect(() => {
    onChange({
      questionIds,
      oralQuestionIds: oralQuestionIds.filter(id => questionIds.includes(id)),
      presence
    });
  }, [questionIds, oralQuestionIds, onChange, presence]);

  const orderedQuestions = useMemo(() => {
    const map = new Map(questions.map(item => [questionKey(item), item]));
    return questionOrder
      .map(id => map.get(id))
      .filter(Boolean)
      .concat(questions.filter(item => !questionOrder.includes(questionKey(item))));
  }, [questionOrder, questions]);

  const resetQuestions = () => {
    setQuestionOrder([]);
    setQuestionIds([]);
    setOralQuestionIds([]);
  };

  return (
    <Flex vertical gap={16}>
      <FormInfo
        title={formatMessage({ id: 'aiVideoInterview' })}
        column={2}
        list={[
          <Select
            name="questionModelId"
            label={formatMessage({ id: 'pickInterviewModel' })}
            rule="REQ"
            options={modelOptions}
            onChange={value => {
              setQuestionModelId(value);
              resetQuestions();
            }}
          />,
          <Select
            name="digitalId"
            label={formatMessage({ id: 'digital' })}
            rule="REQ"
            options={digitalOptions}
            onChange={value => {
              setDigitalId(value);
              resetQuestions();
            }}
          />
        ]}
      />
      <QuestionPanel
        useFormContext={FormInfo.useFormContext}
        orderedQuestions={orderedQuestions}
        setQuestionOrder={setQuestionOrder}
        questionIds={questionIds}
        setQuestionIds={setQuestionIds}
        oralQuestionIds={oralQuestionIds}
        setOralQuestionIds={setOralQuestionIds}
        questionModelId={questionModelId}
        digitalId={digitalId}
      />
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
                { value: 'video_first', label: formatMessage({ id: 'answerQuizFirst' }) }
              ]}
            />
          ) : null,
          presence.soft ? <InputNumber name="abilitySoft" label={formatMessage({ id: 'abilitySoft' })} min={0} max={100} /> : null,
          presence.hard ? <InputNumber name="abilityHard" label={formatMessage({ id: 'abilityHard' })} min={0} max={100} /> : null,
          presence.oral ? <InputNumber name="abilityOral" label={formatMessage({ id: 'abilityOral' })} min={0} max={100} /> : null
        ].filter(Boolean)}
      />
      <AbilityMixSync useFormContext={FormInfo.useFormContext} questions={questions} questionIds={questionIds} oralQuestionIds={oralQuestionIds} />
      <FormInfo
        title={formatMessage({ id: 'reportNotify' })}
        column={2}
        list={[
          <Select name="digestFrequency" label={formatMessage({ id: 'digestShort' })} options={DIGESTS.map(value => ({ value, label: formatMessage({ id: `digest_${value}` }) }))} />,
          <FormSwitch name="autoSendPersonalReport" label={formatMessage({ id: 'candidateReport' })} />
        ]}
      />
    </Flex>
  );
});

const ChannelTable = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:TablePage']
})(({ remoteModules, job, board, post }) => {
  const [usePreset, TablePage] = remoteModules;
  const { apis } = usePreset();
  const { formatMessage } = useIntl();
  const { message } = App.useApp();
  const tableRef = useRef(null);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const closed = job.status === 'closed';

  const save = async (api, data) => {
    const result = await post(api, data);
    if (result) {
      tableRef.current?.reload();
    }
    return result;
  };

  const nameOf = item => {
    if (item.type === 'default') return formatMessage({ id: 'defaultChannel' });
    if (item.type === 'share') return formatMessage({ id: 'systemShare' });
    return item.name;
  };

  const actionsOf = item => {
    if (item.type === 'default') {
      return <span className={style.muted}>{formatMessage({ id: 'inviteDefault' })}</span>;
    }
    if (item.type === 'seek') {
      const published = item.status === 'published';
      return (
        <Button size="small" type="link" disabled={closed} title={formatMessage({ id: 'seekHint' })} onClick={() => save(apis.talentSaas.tenant.ta.seek, { jobId: job.id, published: !published })}>
          {formatMessage({ id: published ? 'seekUnpublish' : 'seekPublish' })}
        </Button>
      );
    }
    return (
      <Flex gap={4}>
        <Button
          size="small"
          type="link"
          onClick={async () => {
            await navigator.clipboard.writeText(item.applyUrl);
            message.success(formatMessage({ id: 'copyLink' }));
          }}
        >
          {formatMessage({ id: 'link' })}
        </Button>
        <Popover trigger="click" content={<QRCode value={item.applyUrl} />}>
          <Button size="small" type="link">
            {formatMessage({ id: 'qrCode' })}
          </Button>
        </Popover>
        {item.type === 'share' ? (
          <Popover
            trigger="click"
            content={
              <Flex vertical align="center" gap={8}>
                <span className={style.muted}>{formatMessage({ id: 'posterTagline' })}</span>
                <strong>{job.name}</strong>
                <QRCode value={item.applyUrl} />
              </Flex>
            }
          >
            <Button size="small" type="link">
              {formatMessage({ id: 'poster' })}
            </Button>
          </Popover>
        ) : null}
      </Flex>
    );
  };

  const addChannel = async () => {
    setAdding(true);
    try {
      const result = await save(apis.talentSaas.tenant.ta.channelSave, { jobId: job.id, name: name.trim(), type: 'custom' });
      if (result) {
        setName('');
      }
    } finally {
      setAdding(false);
    }
  };

  return (
    <>
      <TablePage
        ref={tableRef}
        {...apis.talentSaas.tenant.ta.channelList}
        params={{ jobId: job.id }}
        name="ta-job-channels"
        rowKey="id"
        pagination={{ open: false, paramsType: 'params' }}
        dataFormat={data => ({ list: data || [], total: (data || []).length })}
        columns={[
          {
            name: 'name',
            title: formatMessage({ id: 'channel' }),
            getValueOf: item => nameOf(item)
          },
          {
            name: 'type',
            title: formatMessage({ id: 'channelType' }),
            getValueOf: item => formatMessage({ id: item.type === 'custom' ? 'customChannel' : item.type === 'seek' ? 'thirdPartyChannel' : 'systemChannel' })
          },
          {
            name: 'status',
            title: formatMessage({ id: 'status' }),
            getValueOf: item => (item.type === 'seek' ? formatMessage({ id: item.status === 'published' ? 'published' : 'unpublished' }) : '-')
          },
          {
            name: 'candidates',
            title: formatMessage({ id: 'candidates' }),
            getValueOf: item => String(board?.channelCounts?.[item.id] || 0)
          },
          { name: 'actions', title: formatMessage({ id: 'channelActions' }), getValueOf: item => actionsOf(item) }
        ]}
      />
      {closed ? null : (
        <Space.Compact className={style.channelAdd}>
          <Input value={name} maxLength={50} placeholder={formatMessage({ id: 'channelNamePlaceholder' })} onChange={event => setName(event.target.value)} onPressEnter={() => name.trim() && !adding && addChannel()} />
          <Button disabled={!name.trim()} loading={adding} onClick={addChannel}>
            {formatMessage({ id: 'addChannel' })}
          </Button>
        </Space.Compact>
      )}
    </>
  );
});

const JobSetup = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:FormInfo']
})(({ remoteModules, job, board, post, reload }) => {
  const [usePreset, FormInfo] = remoteModules;
  const { FormModal } = FormInfo;
  const { ajax, apis } = usePreset();
  const { formatMessage } = useIntl();
  const { message } = App.useApp();
  const { data: questions, reload: reloadQuestions } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.jobQuestions, { params: { id: job.id } }));
  const { data: models } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.modelList, { params: { perPage: 100 } }));
  const { data: digitals } = useFetch(apis.talentSaas.tenant.ta.digitalList);
  const [editing, setEditing] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [savingStage, setSavingStage] = useState('');
  const criteriaRef = useRef([]);
  const questionRef = useRef({});
  const [changeCriteria] = useState(() => next => {
    criteriaRef.current = next;
  });
  const [changeQuestions] = useState(() => next => {
    questionRef.current = next;
  });

  const locked = !!job.locked;
  const ai = job.aiInterview || {};
  const profile = profileOf(job);
  const criteria = criteriaOf(job);
  const modelOptions = optionList(models);
  const digitalOptions = digitalOptionList(digitals);
  // 没有自定义正文时发送的是系统模板，旧数据里残留的主题不生效
  const customMail = job.humanInterview?.html ? job.humanInterview : null;
  const optionsReady = !!models && !!digitals;
  const digitalLabel = digitalOptions.find(item => item.value === String(ai.digitalId || ''))?.label;

  const openPreview = async () => {
    if (!ai.questionModelId || !ai.digitalId) {
      return;
    }
    setPreviewLoading(true);
    try {
      const { data: resData } = await ajax(
        Object.assign({}, apis.talentSaas.tenant.ta.modelPreview, {
          params: { id: ai.questionModelId, digitalId: ai.digitalId }
        })
      );
      if (resData.code !== 0) {
        // ajax errorHandler 已提示，勿再 toast
        return;
      }
      const payload = resData.data || {};
      if (!applyAiInterviewRemote({ cdnUrl: payload.remote?.url, version: payload.remote?.version }) || !payload.apiHost) {
        message.error(formatMessage({ id: 'previewUnavailable' }));
        return;
      }
      const selectedIds = (ai.questionIds || []).map(String);
      const pageData = payload.pageData || [];
      const previewQuestions = selectedIds.length ? selectedIds.map(id => pageData.find(item => String(item.questionDigitalId) === id)).filter(Boolean) : pageData;
      if (!previewQuestions.length) {
        message.warning(formatMessage({ id: 'previewQuestionsEmpty' }));
        return;
      }
      setPreview({ questions: previewQuestions, apiHost: payload.apiHost });
    } catch (_e) {
      // 网络/业务码错误已由 ajax errorHandler 弹出
    } finally {
      setPreviewLoading(false);
    }
  };

  // 只提交当前分区的字段，其余配置由后端保留
  const save = async patch => {
    const result = await post(apis.talentSaas.tenant.ta.jobSave, Object.assign({ id: job.id }, patch));
    if (!result) {
      return false;
    }
    message.success(formatMessage({ id: 'saved' }));
    setEditing('');
    reload();
    return true;
  };

  const editors = {
    profile: {
      title: 'jobProfile',
      data: {
        name: job.name,
        department: job.department || undefined,
        location: job.location || undefined,
        ownerName: job.ownerName ? { id: job.ownerEmail || job.ownerName, name: job.ownerName, email: job.ownerEmail } : undefined,
        deadline: formatDeadline(job.deadline),
        experience: profile.experience,
        education: profile.education,
        responsibilities: profile.responsibilities,
        requirements: profile.requirements
      },
      children: <ProfileFields />,
      onSubmit: values =>
        save({
          name: values.name,
          department: selectText(values.department),
          location: selectText(values.location),
          ownerName: ownerNameOf(values.ownerName),
          ownerEmail: ownerEmailOf(values.ownerName),
          deadline: formatDeadline(values.deadline),
          jd: [job.profile?.rawJd, values.responsibilities, values.requirements].filter(Boolean).join('\n\n'),
          profile: Object.assign({}, job.profile, {
            responsibilities: values.responsibilities || '',
            requirements: values.requirements || '',
            experience: values.experience,
            education: values.education
          })
        })
    },
    interview: {
      title: 'aiInterview',
      data: {
        questionModelId: String(ai.questionModelId || '') || undefined,
        digitalId: String(ai.digitalId || '') || undefined,
        answerOrder: ai.answerOrder || 'video',
        abilitySoft: ai.abilityMix?.soft ?? 50,
        abilityHard: ai.abilityMix?.hard ?? 50,
        abilityOral: ai.abilityMix?.oral ?? 0,
        digestFrequency: digestOf(ai),
        autoSendPersonalReport: !!ai.autoSendPersonalReport
      },
      children: <InterviewFields ai={ai} modelOptions={modelOptions} digitalOptions={digitalOptions} onChange={changeQuestions} />,
      onSubmit: async values => {
        const result = await save({
          aiInterview: Object.assign(
            {
              questionModelId: values.questionModelId,
              digitalId: values.digitalId,
              answerOrder: values.answerOrder,
              abilityMix: fitAbilityMix({ soft: values.abilitySoft, hard: values.abilityHard, oral: values.abilityOral }, questionRef.current.presence || { soft: true, hard: true, oral: true }),
              autoSendPersonalReport: !!values.autoSendPersonalReport,
              ownerDigest: values.digestFrequency !== 'never',
              digestFrequency: values.digestFrequency
            },
            questionRef.current
          )
        });
        if (result) {
          reloadQuestions();
        }
        return result;
      }
    },
    screening: {
      title: 'screening',
      data: {},
      children: <ScreeningFields initial={criteria} jobData={Object.assign({ location: job.location }, profile)} onChange={changeCriteria} />,
      onSubmit: () => {
        const next = criteriaRef.current;
        const valueOf = type => next.find(item => item.type === type)?.value;
        return save({
          pipelineConfig: { screening: next.length > 0 },
          screeningRules: {
            enabled: next.length > 0,
            minYears: Number(valueOf('experience')) || 0,
            requiredKeywords: splitKeywords(valueOf('skills')),
            education: valueOf('education') || '',
            criteria: next
          }
        });
      }
    },
    mail: {
      title: 'humanTemplate',
      data: { humanSubject: customMail?.subject || '', humanHtml: customMail?.html || '' },
      children: <MailTemplateEditor language={ai.language} jobName={job.name} />,
      onSubmit: values => save({ humanInterview: { subject: values.humanSubject, html: values.humanHtml } })
    }
  };
  const editor = editors[editing];

  const stages = [
    { key: 'offer', enabledKey: 'offerEnabled', label: 'offer', hint: 'offerStageHint' },
    { key: 'hired', enabledKey: 'hiredEnabled', label: 'hiredStage', hint: 'hiredStageHint' }
  ];

  return (
    <div className={style.setup}>
      <Section title={formatMessage({ id: 'jobProfile' })} hint={formatMessage({ id: 'jobProfileHint' })} onEdit={locked ? null : () => setEditing('profile')}>
        <ProfileSummary job={job} />
      </Section>

      <Section
        title={formatMessage({ id: 'aiInterview' })}
        hint={formatMessage({ id: 'aiInterviewHint' })}
        locked={locked ? formatMessage({ id: 'aiInterviewLocked' }) : null}
        onEdit={locked || !optionsReady ? null : () => setEditing('interview')}
        extra={
          <Button size="small" loading={previewLoading} disabled={!ai.questionModelId || !ai.digitalId} onClick={openPreview}>
            {formatMessage({ id: 'preview' })}
          </Button>
        }
      >
        <InterviewSummary ai={ai} questions={questions?.pageData || []} modelOptions={modelOptions} digitalOptions={digitalOptions} />
      </Section>

      <Section title={formatMessage({ id: 'screening' })} hint={formatMessage({ id: 'screeningHint' })} locked={locked ? formatMessage({ id: 'screeningLocked' }) : null} onEdit={() => setEditing('screening')}>
        <ScreeningSummary criteria={criteria} />
        {criteria.length ? (
          <ScreeningActions
            passToAi={screeningActionsOf(job.screeningRules).passToAi}
            failArchive={screeningActionsOf(job.screeningRules).failArchive}
            canPassToAi={job.pipelineConfig?.aiInterview !== false}
            saving={savingStage}
            onChange={async (key, checked) => {
              setSavingStage(key);
              try {
                await save({ screeningRules: { [key]: checked } });
              } finally {
                setSavingStage('');
              }
            }}
          />
        ) : null}
      </Section>

      <Section title={formatMessage({ id: 'humanTemplate' })} hint={formatMessage({ id: 'humanTemplateHint' })} onEdit={() => setEditing('mail')}>
        <div className={style.setupMail}>
          <strong>{formatMessage({ id: customMail ? 'mailJobTemplate' : 'mailSystemTemplate' })}</strong>
          {customMail?.subject ? <span>{customMail.subject}</span> : null}
        </div>
      </Section>

      <Section title={formatMessage({ id: 'laterStages' })} hint={formatMessage({ id: 'laterStagesHint' })}>
        {stages.map(item => (
          <div key={item.key} className={style.setupStage}>
            <div>
              <strong>{formatMessage({ id: item.label })}</strong>
              <span>{formatMessage({ id: item.hint })}</span>
            </div>
            <Switch
              checked={job.offerHired?.[item.enabledKey] !== false}
              disabled={locked}
              loading={savingStage === item.key}
              aria-label={formatMessage({ id: item.label })}
              onChange={async checked => {
                setSavingStage(item.key);
                try {
                  await save({ pipelineConfig: { [item.key]: checked }, offerHired: { [item.enabledKey]: checked } });
                } finally {
                  setSavingStage('');
                }
              }}
            />
          </div>
        ))}
      </Section>

      <Section title={formatMessage({ id: 'channels' })} hint={formatMessage({ id: 'channelsHint' })}>
        <ChannelTable job={job} board={board} post={post} />
      </Section>

      {editor ? (
        <FormModal
          open
          width={960}
          title={formatMessage({ id: editor.title })}
          saveText={formatMessage({ id: 'save' })}
          cancelText={formatMessage({ id: 'cancel' })}
          onClose={() => setEditing('')}
          formProps={{ data: editor.data, onSubmit: editor.onSubmit }}
        >
          {editor.children}
        </FormModal>
      ) : null}
      <InterviewPreview open={!!preview} title={digitalLabel || formatMessage({ id: 'preview' })} questions={preview?.questions} apiHost={preview?.apiHost} onClose={() => setPreview(null)} />
    </div>
  );
});

export default JobSetup;
