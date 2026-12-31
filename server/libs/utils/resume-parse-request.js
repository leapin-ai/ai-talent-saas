/** 阿里云简历解析接口：file_cont 的 base64 不超过 8M，超过后改传 file_url */
const FILE_CONT_MAX_BASE64 = 8 * 1024 * 1024;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const base64LengthOf = buffer => Math.ceil(Buffer.byteLength(buffer) / 3) * 4;

const publicResumeFileUrl = (url, origin) => {
  const text = String(url || '').trim();
  if (!text) {
    return '';
  }
  let absolute = text;
  if (!/^https?:\/\//i.test(text)) {
    const base = String(origin || '').replace(/\/$/, '');
    if (!base || !text.startsWith('/')) {
      return '';
    }
    absolute = `${base}${text}`;
  }
  try {
    const parsed = new URL(absolute);
    if (!/^https?:$/i.test(parsed.protocol) || LOOPBACK_HOSTS.has(parsed.hostname)) {
      return '';
    }
    return absolute;
  } catch (e) {
    return '';
  }
};

const resumeParseBodyOf = async ({ fileId, filename, buffer, needAvatar, getFileUrl, origin }) => {
  const body = { file_name: filename, need_avatar: needAvatar };
  if (base64LengthOf(buffer) <= FILE_CONT_MAX_BASE64) {
    body.file_cont = Buffer.from(buffer).toString('base64');
    return body;
  }
  const fileUrl = publicResumeFileUrl(await getFileUrl(fileId), origin);
  if (!fileUrl) {
    throw new Error('resume file too large');
  }
  body.file_url = fileUrl;
  return body;
};

module.exports = { FILE_CONT_MAX_BASE64, base64LengthOf, publicResumeFileUrl, resumeParseBodyOf };
