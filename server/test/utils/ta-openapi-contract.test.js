const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const aiInterview = fs.readFileSync(path.join(__dirname, '../../libs/services/aiInterview.js'), 'utf8');
const taService = fs.readFileSync(path.join(__dirname, '../../libs/services/ta.js'), 'utf8');

test('TA open-api project list always forces scene=interview', () => {
  assert.match(aiInterview, /scene: 'interview'/);
  assert.match(aiInterview, /listInterviewProjects/);
  assert.match(aiInterview, /client\/project\/create/);
  assert.match(aiInterview, /client\/project-question\/create/);
  assert.doesNotMatch(aiInterview, /openApiRequest\(credentials, 'project-question\/create'/);
});

test('TA job activation binds questionIds before opening the interview project', () => {
  assert.match(taService, /createProjectQuestions/);
  assert.match(taService, /questionIds, questionGroups/);
  assert.doesNotMatch(taService, /TA project questions/);
});

test('TA invite and sync call documented open-api paths', () => {
  ['project/invite-candidate', 'project/invite-list', 'project/invite-resend', 'project/invite-modify-expires', 'project/interview-list', 'statistics/dashboard'].forEach(pathname => {
    assert.match(aiInterview, new RegExp(pathname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  });
  assert.match(taService, /inviteCandidate/);
  assert.match(taService, /normalizeInvitePhone/);
  assert.match(aiInterview, /normalizeInvitePhone/);
  assert.match(taService, /syncAllInterviews/);
  assert.match(taService, /listInvites/);
  assert.match(taService, /publicUpload/);
  assert.match(taService, /sendOwnerDigests/);
});

test('TA job save keeps screening rules editable after the job is opened', () => {
  const saveJob = taService.slice(taService.indexOf('const saveJob = '), taService.indexOf('const parseJd = '));
  assert.match(saveJob, /职位开启后仍可改筛选条件/);
  assert.match(saveJob, /screening: data\.pipelineConfig\.screening/);
  assert.doesNotMatch(saveJob, /筛选项锁定/);
});

test('TA invite returns a completed add when screening archives the new application', () => {
  const inviteCandidate = taService.slice(taService.indexOf('const inviteCandidate = '), taService.indexOf('const requireBatchJob = '));
  assert.match(inviteCandidate, /screeningFailed: true/);
});

test('TA invites let the interview system notify and never request a no-login link', () => {
  const inviteOne = taService.slice(taService.indexOf('const inviteOne = '), taService.indexOf('taInvite.create('));
  assert.match(inviteOne, /needLoginShorten: false/);
  assert.match(inviteOne, /needNotice: true/);
});

test('TA project create strips questionnaire hardSkills', () => {
  assert.match(taService, /stripQuestionnaire/);
  assert.match(taService, /delete next\.questionnaire\.hardSkills/);
});

test('TA interview projects authenticate with email or phone', () => {
  assert.match(taService, /authentication: 'emailOrPhone'/);
  assert.match(taService, /saveInterviewProject/);
  assert.match(aiInterview, /client\/project\/save/);
});
