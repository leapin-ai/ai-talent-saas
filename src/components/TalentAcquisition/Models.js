import { useNavigate } from 'react-router-dom';
import { createWithRemoteLoader } from '@kne/remote-loader';
import { useIntl } from '@kne/react-intl';
import { Page } from '@kne/system-layout';
import withLocale from './withLocale';
import SettingGuide from './SettingGuide';
import style from './style.module.scss';

const CARD_MODE_KEY = 'TA-MODELS_TABLE_PAGE_CARD_MODE';

const skillTags = (value, formatMessage) => {
  if (!value) return [];
  const labelOf = item => {
    const name = item && typeof item === 'object' ? item.name || item.title || item.code : item;
    if (String(name) === 'oral' || (item && item.code === 'oral')) {
      return formatMessage ? formatMessage({ id: 'oralSkill' }) : name;
    }
    return name;
  };
  if (Array.isArray(value)) {
    return value.map(labelOf).filter(Boolean);
  }
  return [String(labelOf(value))];
};

const languageLabel = (language, formatMessage) => {
  if (language === 'zh-CN') {
    return formatMessage({ id: 'langZh' });
  }
  if (language === 'en-US') {
    return formatMessage({ id: 'langEn' });
  }
  return language || '-';
};

const skillSections = (item, formatMessage) => {
  const tags = skillTags(item.skillGroups || item.groups || item.softSkills || item.hardSkills, formatMessage);
  if (!tags.length) {
    return [];
  }
  const weights = item.typeWeight && !Array.isArray(item.typeWeight) ? item.typeWeight : {};
  const hasHard = Number(weights.hard_skill) > 0;
  const hasSoft = Number(weights.soft_skill) > 0;
  if (hasHard && !hasSoft) {
    return [{ key: 'hard', label: formatMessage({ id: 'hardAbility' }), tags, tone: 'blue' }];
  }
  if (hasSoft && !hasHard) {
    return [{ key: 'soft', label: formatMessage({ id: 'softAbility' }), tags, tone: 'green' }];
  }
  return [{ key: 'ability', label: formatMessage({ id: 'abilityTags' }), tags, tone: 'blue' }];
};

const ensureDefaultCardMode = () => {
  try {
    if (!window.localStorage.getItem(CARD_MODE_KEY)) {
      window.localStorage.setItem(CARD_MODE_KEY, 'card');
    }
  } catch (e) {
    // ignore quota / private mode
  }
};

const Models = createWithRemoteLoader({
  modules: ['components-core:Global@usePreset', 'components-core:TablePage', 'components-core:Filter']
})(
  withLocale(({ remoteModules, baseUrl, guard }) => {
    const [usePreset, TablePage, Filter] = remoteModules;
    const { SuperSelectFilterItem } = Filter.fields;
    const { formatMessage } = useIntl();
    const navigate = useNavigate();
    const { apis } = usePreset();
    ensureDefaultCardMode();

    const renderCards = ({ dataSource = [], empty }) => {
      if (!dataSource.length) {
        return empty;
      }
      return (
        <div className={style.modelGrid}>
          {dataSource.map(item => {
            const count = item.questionCount ?? item.questions?.length;
            const sections = skillSections(item, formatMessage);
            return (
              <div key={item.id} className={style.modelCard} onClick={() => navigate(`${baseUrl}/models/${item.id}`)}>
                <h3>{item.name}</h3>
                <div className={style.muted}>
                  {languageLabel(item.language, formatMessage)}
                  {count != null ? ` · ${formatMessage({ id: 'questionCount' }, { count })}` : ''}
                </div>
                {sections.map(section => (
                  <div key={section.key} className={style.modelSkillBlock}>
                    <div className={style.modelSkillHead}>
                      {section.label} <em>{section.tags.length}</em>
                    </div>
                    <div className={style.tagList}>
                      {section.tags.map(tag => (
                        <span key={`${section.key}-${tag}`} className={`${style.badge} ${section.tone === 'green' ? style.badgeGreen : style.badgeBlue}`}>
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      );
    };

    const page = (
      <SettingGuide>
        <Page title={formatMessage({ id: 'models' })}>
          <div className={style.banner}>{formatMessage({ id: 'readonlyModel' })}</div>
          <TablePage
            {...apis.talentSaas.tenant.ta.modelList}
            name="ta-models"
            rowKey="id"
            renderCard={renderCards}
            renderMobile={renderCards}
            pagination={{ paramsType: 'params', forcePagination: true }}
            search={{ name: 'keyword', label: formatMessage({ id: 'searchModel' }), placeholder: formatMessage({ id: 'searchModel' }) }}
            filter={{
              list: [
                {
                  type: SuperSelectFilterItem,
                  props: {
                    name: 'language',
                    label: formatMessage({ id: 'language' }),
                    single: true,
                    options: [
                      { value: 'zh-CN', label: formatMessage({ id: 'langZh' }) },
                      { value: 'en-US', label: formatMessage({ id: 'langEn' }) }
                    ]
                  }
                }
              ],
              mapFilterValue: value => ({
                filter: Filter.getFilterValue(value)
              })
            }}
            columns={[
              {
                name: 'name',
                title: formatMessage({ id: 'models' }),
                renderType: 'main',
                onClick: ({ colItem }) => navigate(`${baseUrl}/models/${colItem.id}`)
              },
              { name: 'language', title: formatMessage({ id: 'language' }), getValueOf: item => languageLabel(item.language, formatMessage) },
              {
                name: 'questionCount',
                title: formatMessage({ id: 'questions' }),
                getValueOf: item => item.questionCount ?? item.questions?.length ?? '-'
              },
              {
                name: 'options',
                title: '',
                renderType: 'options',
                fixed: 'right',
                getValueOf: item => [{ children: formatMessage({ id: 'viewDetail' }), onClick: () => navigate(`${baseUrl}/models/${item.id}`) }]
              }
            ]}
          />
        </Page>
      </SettingGuide>
    );
    return typeof guard === 'function' ? guard(page) : page;
  })
);

export default Models;
