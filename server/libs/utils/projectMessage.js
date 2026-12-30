const { createIntl, createIntlCache } = require('@formatjs/intl');

const PROJECT_NAMESPACE = 'project';
const cache = createIntlCache();

const packs = {
  'zh-CN': require('../locale/zh-CN'),
  'en-US': require('../locale/en-US')
};

/** 与消息模版 CODE[zh-CN]/CODE[en-US] 一致：仅 zh-CN 用中文，其余默认英文 */
const normalizeMessageLanguage = language => (language === 'zh-CN' ? 'zh-CN' : 'en-US');

const orgPrefix = value => {
  const text = String(value || '').trim();
  return text ? `${text} ` : '';
};

const syncIntl = language => {
  const locale = normalizeMessageLanguage(language);
  return createIntl(
    {
      locale,
      defaultLocale: 'zh-CN',
      messages: packs[locale]
    },
    cache
  );
};

const formatProjectMessageSync = (language, id, values) => syncIntl(language).formatMessage({ id }, values);

const formatProjectMessage = async (fastify, language, id, values, namespace = PROJECT_NAMESPACE) => {
  const locale = normalizeMessageLanguage(language);
  if (fastify?.intl && typeof fastify.intl.createIntl === 'function') {
    const intl = await fastify.intl.createIntl(locale, namespace);
    if (intl.messages && intl.messages[id] != null) {
      return intl.formatMessage({ id }, values);
    }
  }
  return formatProjectMessageSync(locale, id, values);
};

module.exports = {
  PROJECT_NAMESPACE,
  normalizeMessageLanguage,
  orgPrefix,
  formatProjectMessageSync,
  formatProjectMessage
};
