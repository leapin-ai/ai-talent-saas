const test = require('node:test');
const assert = require('node:assert/strict');
const { FILE_CONT_MAX_BASE64, resumeParseBodyOf, publicResumeFileUrl } = require('../../libs/utils/resume-parse-request');

const bytesForBase64 = length => Buffer.alloc(Math.floor((length / 4) * 3));

test('small resume stays on base64 content', async () => {
  const buffer = Buffer.from('resume');
  const body = await resumeParseBodyOf({
    fileId: 'f1',
    filename: 'resume.pdf',
    buffer,
    needAvatar: 1,
    origin: 'https://talent.example.com',
    getFileUrl: async () => {
      throw new Error('small file should not ask for a url');
    }
  });
  assert.equal(body.file_cont, buffer.toString('base64'));
  assert.equal(body.file_url, undefined);
  assert.equal(body.file_name, 'resume.pdf');
});

test('large resume is sent as a public file url', async () => {
  const buffer = bytesForBase64(FILE_CONT_MAX_BASE64 + 4);
  const body = await resumeParseBodyOf({
    fileId: 'f2',
    filename: 'resume.pdf',
    buffer,
    needAvatar: 1,
    origin: 'https://talent.example.com',
    getFileUrl: async () => 'https://oss.example.com/resume.pdf?sig=1'
  });
  assert.equal(body.file_url, 'https://oss.example.com/resume.pdf?sig=1');
  assert.equal(body.file_cont, undefined);
  assert.equal(body.file_name, 'resume.pdf');
});

test('large local resume uses the public origin and rejects a loopback link', async () => {
  assert.equal(publicResumeFileUrl('/api/v1/static/file/a.pdf', 'https://talent.example.com'), 'https://talent.example.com/api/v1/static/file/a.pdf');
  assert.equal(publicResumeFileUrl('/api/v1/static/file/a.pdf', 'http://localhost:3050'), '');
  await assert.rejects(
    () =>
      resumeParseBodyOf({
        fileId: 'f3',
        filename: 'resume.pdf',
        buffer: bytesForBase64(FILE_CONT_MAX_BASE64 + 4),
        needAvatar: 0,
        origin: 'http://localhost:3050',
        getFileUrl: async () => '/api/v1/static/file/a.pdf'
      }),
    /resume file too large/
  );
});
