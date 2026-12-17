const zhCN = require('./zh-CN');
const enUS = require('./en-US');

const LOCALES = {
  'zh-CN': zhCN,
  'en-US': enUS
};

/** 与消息模版 CODE[zh-CN]/CODE[en-US] 一致：仅 zh-CN 用中文，其余默认英文 */
const normalizeMessageLanguage = language => (language === 'zh-CN' ? 'zh-CN' : 'en-US');

const getMessageLocale = language => LOCALES[normalizeMessageLanguage(language)];

module.exports = { getMessageLocale, normalizeMessageLanguage };
