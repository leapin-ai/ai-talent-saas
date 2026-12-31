import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import { useFetch } from '@kne/react-fetch';
import { App, Avatar, Button, Select } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { applyAiInterviewRemote } from '../../preset';
import withLocale from './withLocale';
import { questionKey, questionTitle, skillOf } from './JobCreateWizard';
import InterviewPreview from './InterviewPreview';
import style from './style.module.scss';

const LANGUAGE_LABEL = { 'zh-CN': 'langZh', 'en-US': 'langEn' };
const CARD_MODE_KEY = 'TA-MODEL-QUESTIONS_TABLE_PAGE_CARD_MODE';

const toDigital = item => ({
  value: String(item.digitalId || item.digital?.id || item.id),
  label: item.digital?.name || item.name || String(item.digitalId || item.id),
  coverUrl: item.coverUrl,
  isDefault: item.isDefault
});

const ensureDefaultCardMode = () => {
  try {
    if (!window.localStorage.getItem(CARD_MODE_KEY)) {
      window.localStorage.setItem(CARD_MODE_KEY, 'card');
    }
  } catch (e) {
    // ignore quota / private mode
  }
};

const ModelQuestionCard = ({ item, collapsed, onToggle }) => {
  const { formatMessage } = useIntl();
  const targetType = item.targetType || [];
  const ability = targetType.includes('hard_skill') ? 'hard' : targetType.includes('soft_skill') ? 'soft' : null;
  const skill = skillOf(item);
  const options = item.answerOptions || [];
  const isVideo = item.answerType === 'video';

  return (
    <div className={style.modelQuestion}>
      <h4 className={style.modelQuestionTitle}>{questionTitle(item)}</h4>
      <div className={style.modelQuestionMeta}>
        <div className={style.modelQuestionTags}>
          {ability ? <span className={ability === 'hard' ? style.abilityHard : style.abilitySoft}>{formatMessage({ id: ability === 'hard' ? 'hardAbility' : 'softAbility' })}</span> : null}
          {skill ? <span className={style.modelSkillTag}>{skill}</span> : null}
          {targetType.includes('oral') ? <span className={style.modelOralTag}>{formatMessage({ id: 'oralScoreToggle' })}</span> : null}
        </div>
        <div className={style.modelQuestionSide}>
          {isVideo && item.answerMaxTime ? <span>{formatMessage({ id: 'answerTimeRange' }, { min: item.answerMinTime || 0, max: item.answerMaxTime })}</span> : null}
          {isVideo && item.hasProbe ? <span>{formatMessage({ id: 'aiFollowUp' })}</span> : null}
        </div>
      </div>
      {options.length ? (
        <>
          <button type="button" className={style.modelAnswerToggle} aria-expanded={!collapsed} onClick={onToggle}>
            <RightOutlined rotate={collapsed ? 0 : 90} />
            {formatMessage({ id: 'answerOptions' })}
            {collapsed ? <span>{formatMessage({ id: 'answerOptionCount' }, { count: options.length })}</span> : null}
          </button>
          {collapsed ? null : (
            <ol className={style.modelAnswerOptions}>
              {options.map((option, index) => (
                <li key={index}>
                  <span>{String.fromCharCode(65 + index)}</span>
                  {option}
                </li>
              ))}
            </ol>
          )}
        </>
      ) : null}
    </div>
  );
};

const ModelDetail = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:TablePage']
})(
  withLocale(({ remoteModules, guard }) => {
    const [usePreset, TablePage] = remoteModules;
    const { ajax, apis } = usePreset();
    const { formatMessage } = useIntl();
    const { message } = App.useApp();
    const { id } = useParams();
    const [selectedDigitalId, setSelectedDigitalId] = useState(null);
    const [collapsedIds, setCollapsedIds] = useState([]);
    const [preview, setPreview] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const { data, isComplete } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.modelDetail, { params: Object.assign({ id }, selectedDigitalId ? { digitalId: selectedDigitalId } : {}) }));
    const { data: digitalData } = useFetch(Object.assign({}, apis.talentSaas.tenant.ta.digitalList, { params: { withMedia: true } }));
    ensureDefaultCardMode();

    const model = data?.model || {};
    const digitals = (digitalData?.pageData || []).map(toDigital);
    const digitalId = selectedDigitalId || (digitals.find(item => item.isDefault) || digitals[0])?.value;
    const currentDigital = digitals.find(item => item.value === digitalId);
    const languageText = language => (LANGUAGE_LABEL[language] ? formatMessage({ id: LANGUAGE_LABEL[language] }) : language || '-');

    const openPreview = async digital => {
      if (!digital) {
        return;
      }
      setPreviewLoading(true);
      try {
        const { data: resData } = await ajax(
          Object.assign({}, apis.talentSaas.tenant.ta.modelPreview, {
            params: { id, digitalId: digital.value }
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
        if (!(payload.pageData || []).length) {
          message.warning(formatMessage({ id: 'previewQuestionsEmpty' }));
          return;
        }
        setPreview({ digital, questions: payload.pageData, apiHost: payload.apiHost });
      } catch (_e) {
        // 网络/业务码错误已由 ajax errorHandler 弹出
      } finally {
        setPreviewLoading(false);
      }
    };

    const renderDigital = item => (
      <span className={style.digitalOption}>
        <Avatar size={36} src={item.coverUrl || undefined}>
          {String(item.label || '').slice(0, 1)}
        </Avatar>
        <span className={style.digitalOptionText}>
          <strong>{item.label}</strong>
        </span>
      </span>
    );

    const renderCards = ({ dataSource = [], empty }) => {
      if (!dataSource.length) {
        return empty;
      }
      return (
        <div className={style.modelQuestionList}>
          {dataSource.map(item => {
            const key = questionKey(item);
            return <ModelQuestionCard key={key} item={item} collapsed={collapsedIds.includes(key)} onToggle={() => setCollapsedIds(current => (current.includes(key) ? current.filter(value => value !== key) : [...current, key]))} />;
          })}
        </div>
      );
    };

    const questionParams = useMemo(() => Object.assign({ id }, digitalId ? { digitalId } : {}), [id, digitalId]);

    const page = (
      <Page back title={model.name || formatMessage({ id: 'models' })}>
        <div className={style.modelDetail}>
          <header className={style.modelHead}>
            <div className={style.modelHeadMain}>
              <ul className={style.modelMeta}>
                <li>
                  <em>{formatMessage({ id: 'language' })}</em>
                  <strong>{languageText(model.language)}</strong>
                </li>
                <li>
                  <em>{formatMessage({ id: 'modelQuestionTotal' })}</em>
                  <strong>{isComplete ? (data?.questions || []).length : '-'}</strong>
                </li>
              </ul>
              <div className={style.modelDesc}>
                <span>{formatMessage({ id: 'modelDescription' })}</span>
                <p>{model.description || formatMessage({ id: 'modelDescriptionEmpty' })}</p>
              </div>
            </div>
            <div className={style.modelDigital}>
              <div className={style.modelDigitalHead}>
                <span>{formatMessage({ id: 'digital' })}</span>
                <Button type="link" size="small" loading={previewLoading} disabled={!currentDigital} onClick={() => openPreview(currentDigital)}>
                  {formatMessage({ id: 'digitalPreview' })}
                </Button>
              </div>
              <Select
                className={style.modelDigitalSelect}
                variant="borderless"
                value={digitalId}
                options={digitals}
                onChange={value => {
                  setSelectedDigitalId(value);
                  setCollapsedIds([]);
                }}
                aria-label={formatMessage({ id: 'digital' })}
                labelRender={({ value }) => {
                  const current = digitals.find(item => item.value === value);
                  return current ? renderDigital(current) : null;
                }}
                optionRender={({ data: item }) => renderDigital(item)}
              />
            </div>
          </header>

          <TablePage
            key={digitalId || 'default'}
            {...apis.talentSaas.tenant.ta.modelQuestions}
            params={questionParams}
            name="ta-model-questions"
            rowKey="id"
            renderCard={renderCards}
            renderMobile={renderCards}
            pagination={{ paramsType: 'params', forcePagination: true }}
            search={{ name: 'keyword', label: formatMessage({ id: 'searchQuestions' }), placeholder: formatMessage({ id: 'searchQuestions' }) }}
            columns={[
              { name: 'title', title: formatMessage({ id: 'questions' }), renderType: 'main', getValueOf: item => questionTitle(item) },
              {
                name: 'ability',
                title: formatMessage({ id: 'abilityTags' }),
                getValueOf: item => {
                  const targetType = item.targetType || [];
                  if (targetType.includes('hard_skill')) return formatMessage({ id: 'hardAbility' });
                  if (targetType.includes('soft_skill')) return formatMessage({ id: 'softAbility' });
                  return '-';
                }
              },
              { name: 'skill', title: formatMessage({ id: 'abilityTags' }), getValueOf: item => skillOf(item) || '-' },
              {
                name: 'answerTime',
                title: formatMessage({ id: 'answerDuration' }),
                getValueOf: item => {
                  const duration = item.answerType === 'video' && item.answerMaxTime ? formatMessage({ id: 'answerTimeRange' }, { min: item.answerMinTime || 0, max: item.answerMaxTime }) : '';
                  const followUp = item.answerType === 'video' && item.hasProbe ? formatMessage({ id: 'aiFollowUp' }) : '';
                  return [duration, followUp].filter(Boolean).join(' ') || '-';
                },
                render: (_value, { dataSource: item }) => {
                  const duration = item.answerType === 'video' && item.answerMaxTime ? formatMessage({ id: 'answerTimeRange' }, { min: item.answerMinTime || 0, max: item.answerMaxTime }) : '';
                  const followUp = item.answerType === 'video' && item.hasProbe;
                  if (!duration && !followUp) {
                    return '-';
                  }
                  return (
                    <span className={style.modelQuestionSide}>
                      {duration ? <span>{duration}</span> : null}
                      {followUp ? <span>{formatMessage({ id: 'aiFollowUp' })}</span> : null}
                    </span>
                  );
                }
              }
            ]}
          />
        </div>
        <InterviewPreview open={!!preview} title={preview?.digital?.label || formatMessage({ id: 'digitalPreview' })} questions={preview?.questions} apiHost={preview?.apiHost} onClose={() => setPreview(null)} />
      </Page>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default ModelDetail;
