import { withPublicUrl } from '../../commons/publicUrl';

const BASE = withPublicUrl('/offer-templates');

const load = async file => {
  const response = await fetch(`${BASE}/${file}`);
  if (!response.ok) {
    throw new Error(`${file}: ${response.status}`);
  }
  return response;
};

/** 读取 public/offer-templates/<语言> 下的默认模版，内容取自 .live 包内的组件参数默认值 */
export const loadOfferDefaults = async language => {
  const [{ default: JSZip }, index] = await Promise.all([import('jszip'), load(`${language}/index.json`).then(response => response.json())]);
  return Promise.all(
    index.map(async filename => {
      const blob = await (await load(`${language}/${filename}`)).blob();
      const zip = await JSZip.loadAsync(blob);
      const { displayName, description, props } = JSON.parse(await zip.file('manifest.json').async('string'));
      return { filename, blob, name: displayName, description, subject: props.defaults.subject, html: props.defaults.html };
    })
  );
};

const escapeHtml = text => String(text).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

/** 默认模版只用到简单变量和 {% if 变量 %}，预览时直接替换 */
export const fillOfferHtml = (html, values) =>
  html.replace(/\{%\s*if (\w+)\s*%\}([\s\S]*?)\{%\s*endif\s*%\}/g, (match, key, content) => (values[key] ? content : '')).replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => escapeHtml(values[key] || ''));
