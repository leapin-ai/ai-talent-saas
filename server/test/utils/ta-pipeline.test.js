const test = require('node:test');
const assert = require('node:assert/strict');
const {
  runScreening,
  nextStage,
  canMove,
  stageAfterInterview,
  funnelOf,
  screeningRulesOf,
  boardStageOf,
  cumulativeFunnelOf,
  isInterviewDone,
  mapDashboard,
  interviewAbilityStats,
  interviewScoreOf,
  ranksOf,
  screeningRuleStats,
  filterValueOf,
  normalizeParsedResume,
  boardCardOf,
  lastActivityOf,
  resumeDraftOf
} = require('../../libs/utils/ta-pipeline');

test('screening fails when required keyword is missing', () => {
  const result = runScreening({ enabled: true, requiredKeywords: ['python'], minYears: 0 }, { summary: 'java engineer', years: 3 });
  assert.equal(result.passed, false);
  assert.ok(result.reasons.some(item => item.includes('python')));
});

test('screening passes when keywords and years match', () => {
  const result = runScreening({ enabled: true, requiredKeywords: ['python'], minYears: 2 }, { summary: 'python engineer', years: 4 });
  assert.equal(result.passed, true);
});

test('pipeline advances through enabled stages only', () => {
  assert.equal(nextStage('applied', { screening: true, aiInterview: true }), 'ai_interview');
  assert.equal(nextStage('screening', { screening: true, aiInterview: false, interview: true }), 'interview');
  assert.equal(stageAfterInterview({ interview: false, offer: true }), 'offer');
});

test('cannot leave hired except stay, archived is allowed before hired', () => {
  assert.equal(canMove('interview', 'archived'), true);
  assert.equal(canMove('hired', 'archived'), false);
  assert.equal(canMove('hired', 'offer'), false);
});

test('pipeline drag only moves forward into enabled stages', () => {
  assert.equal(canMove('applied', 'screening'), false);
  assert.equal(canMove('applied', 'ai_interview'), true);
  assert.equal(canMove('applied', 'offer'), true);
  assert.equal(canMove('offer', 'hired'), true);
  assert.equal(canMove('interview', 'applied'), false);
  assert.equal(canMove('offer', 'offer'), false);
  assert.equal(canMove('applied', 'ai_interview', { screening: false, aiInterview: true }), true);
  assert.equal(canMove('screening', 'ai_interview', { screening: true, aiInterview: true }), true);
});

test('archived candidate can rejoin a chosen enabled stage', () => {
  assert.equal(canMove('archived', 'applied'), true);
  assert.equal(canMove('archived', 'interview'), true);
  assert.equal(canMove('archived', 'archived'), false);
  assert.equal(canMove('archived', 'ai_interview', { aiInterview: false }), false);
  assert.equal(canMove('archived', 'screening', { screening: true }), false);
  assert.equal(canMove('archived', 'applied'), true);
});

test('legacy screening rules map autoAdvance onto the two later actions', () => {
  assert.deepEqual(screeningRulesOf({ autoAdvance: true }), Object.assign(screeningRulesOf({}), { autoAdvance: true, passToAi: true, failArchive: true }));
  assert.equal(screeningRulesOf({ autoAdvance: false }).passToAi, false);
  assert.equal(screeningRulesOf({ autoAdvance: false }).failArchive, false);
  assert.equal(screeningRulesOf({}).passToAi, false);
  assert.equal(screeningRulesOf({}).failArchive, true);
  assert.equal(boardStageOf('screening'), 'applied');
});

test('funnel counts stages and interview done statuses', () => {
  const funnel = funnelOf([{ stage: 'applied' }, { stage: 'screening' }, { stage: 'hired' }, { stage: 'hired' }]);
  assert.equal(funnel.applied, 2);
  assert.equal(funnel.hired, 2);
  ['completed', 'check', 'ended'].forEach(status => assert.equal(isInterviewDone(status), true));
  ['pending', 'running', 'cancel'].forEach(status => assert.equal(isInterviewDone(status), false));
});

test('dashboard mapper reads open-api aliases and filter objects unwrap', () => {
  const mapped = mapDashboard({ avgScore: 88, softSkillScore: 78, speakingScore: 71, bigFive: { O: 50 } });
  assert.equal(mapped.avgScore, 88);
  assert.equal(mapped.softScore, 78);
  assert.equal(mapped.oralScore, 71);
  assert.equal(mapped.bigFive.O, 50);
  assert.equal(filterValueOf({ value: 'active', label: '进行中' }), 'active');
});

test('parsed resume years and skills feed screening', () => {
  const parsed = normalizeParsedResume({
    workStartTime: new Date(Date.now() - 4 * 365.25 * 86400000),
    skillList: [{ name: 'python' }],
    college: 'Fudan',
    degree: 50
  });
  assert.ok(parsed.years >= 3);
  assert.equal(runScreening({ enabled: true, requiredKeywords: ['python'], minYears: 3, education: '本科' }, parsed).passed, true);
  const unknownDegree = normalizeParsedResume({ college: '图宾根大学', degree: 999, education: '图宾根大学 999' });
  assert.equal(unknownDegree.education, '图宾根大学');
});

test('dashboard mapper reads the ai-interview statistics structure', () => {
  const mapped = mapDashboard({
    overview: { averageScore: 82.5, maxScore: 96, invitedCount: 10, attendedCount: 8, submittedInterviews: 1, checkInterviews: 1, completedInterviews: 5 },
    bigFiveDistribution: { openness: { score: 76 }, neuroticism: { score: 42 } },
    antiCheatingStats: { faceDetectionPassed: 4, faceDetectionFailed: 1, cheatSuspectCount: 1, exceptionCount: 2, totalChecked: 5 }
  });
  assert.equal(mapped.avgScore, 82.5);
  assert.equal(mapped.inviteCount, 10);
  assert.equal(mapped.participateCount, 8);
  assert.equal(mapped.completeCount, 7);
  assert.equal(mapped.reportCount, 5);
  assert.equal(mapped.bigFive.openness, 76);
  assert.deepEqual(mapped.antiCheat, { suspects: 1, exceptions: 2, checks: [{ key: 'faceDetection', passed: 4, total: 5 }] });
});

test('dashboard without scored interviews has no scores, personality or anti-cheat data', () => {
  const mapped = mapDashboard({
    overview: { averageScore: 0, maxScore: 0, invitedCount: 0 },
    bigFiveDistribution: { openness: { score: 0 } },
    antiCheatingStats: { faceDetectionPassed: 0, faceDetectionFailed: 0, totalChecked: 0 }
  });
  assert.equal(mapped.avgScore, null);
  assert.equal(mapped.maxScore, null);
  assert.equal(mapped.inviteCount, 0);
  assert.equal(mapped.bigFive, null);
  assert.equal(mapped.antiCheat, null);
});

test('ability stats come from interview reports', () => {
  const stats = interviewAbilityStats([{ options: { reportScore: '80' }, report: { total_score: 70, soft_skill: { score: 60 } } }, { report: { total_score: 91, soft_skill: { score: 90 }, oral: { score: 71 } } }, { status: 'pending' }]);
  assert.deepEqual(stats.overall, { avg: 85.5, min: 80, max: 91, values: [80, 91] });
  assert.equal(stats.soft.avg, 75);
  assert.equal(stats.oral.avg, 71);
  assert.equal(stats.hard, null);
});

test('screening rule stats count candidates passing each effective rule', () => {
  const rules = { enabled: true, minYears: 3, requiredKeywords: ['python'], education: '' };
  const stats = screeningRuleStats(rules, [{ screeningResult: { passed: true, reasons: [] } }, { screeningResult: { passed: false, reasons: ['years_below_3'] } }, { screeningResult: {} }]);
  assert.deepEqual(
    stats.map(item => [item.type, item.passed, item.total]),
    [
      ['experience', 1, 2],
      ['skills', 2, 2]
    ]
  );
});

test('board card reads stage entry time, current schedule and resume digest', () => {
  const application = { stage: 'interview', taCandidate: { resumeParsed: { years: 5, college: 'MIT', degree: 50 } } };
  const logs = [
    { fromStage: 'applied', toStage: 'interview', note: '', createdAt: '2026-01-01' },
    { fromStage: 'interview', toStage: 'interview', note: 'scheduled old time', createdAt: '2026-01-02' },
    { fromStage: 'interview', toStage: 'archived', note: 'manual', createdAt: '2026-01-03' },
    { fromStage: 'archived', toStage: 'interview', note: 'restored', createdAt: '2026-01-04' }
  ];
  const card = boardCardOf({ application, logs, invites: [{ expiresAt: '2026-01-10' }, { expiresAt: '2026-01-20' }] });
  assert.deepEqual(card, { stageAt: '2026-01-04', fromStage: 'archived', scheduledAt: '', inviteExpiresAt: '2026-01-20', years: 5, education: 'MIT 本科' });
  const rescheduled = logs.concat({ fromStage: 'interview', toStage: 'interview', note: 'scheduled 1月6日 10:00', createdAt: '2026-01-05' });
  const next = boardCardOf({ application, logs: rescheduled });
  assert.equal(next.scheduledAt, '1月6日 10:00');
  assert.equal(next.stageAt, '2026-01-04');
});

test('last activity picks the newer of stage log and invite', () => {
  const logs = [{ toStage: 'screening', note: 'auto screening', createdAt: '2026-01-02' }];
  assert.deepEqual(lastActivityOf({ logs, invites: [{ lastSentAt: '2026-01-01' }] }), { note: 'auto screening', toStage: 'screening', at: '2026-01-02' });
  assert.deepEqual(lastActivityOf({ logs, invites: [{ lastSentAt: '2026-01-03' }] }), { note: 'invited', toStage: 'ai_interview', at: '2026-01-03' });
  assert.equal(lastActivityOf({}), null);
});

test('reviewed resume keeps edits, drops unknown and stale derived fields', () => {
  const draft = resumeDraftOf({
    id: 'x',
    name: '张三',
    phone: { phone: ' 13800000000 ' },
    years: 4,
    skills: ['java'],
    skillList: [{ name: 'python' }],
    workList: [{ company: 'A', endDate: '' }]
  });
  assert.equal(draft.id, undefined);
  assert.equal(draft.phone, '13800000000');
  assert.equal(draft.years, 4);
  assert.deepEqual(draft.skills, ['python']);
  assert.equal(draft.workList[0].sofar, true);
  assert.equal(draft.resumeEdited, true);
  assert.equal(runScreening({ enabled: true, requiredKeywords: ['python'], minYears: 3 }, draft).passed, true);
  assert.equal(runScreening({ enabled: true, requiredKeywords: ['java'] }, draft).passed, false);
});

test('reviewed resume recalculates years from the edited start date and keeps the source text', () => {
  const start = new Date(Date.now() - 6 * 365.25 * 86400000).toISOString();
  const draft = resumeDraftOf({ name: '张三', years: 1, workStartTime: start, rawContent: '熟悉 Kubernetes' });
  assert.equal(draft.years, 6);
  assert.equal(runScreening({ enabled: true, requiredKeywords: ['kubernetes'], minYears: 5 }, draft).passed, true);
});

test('an unavailable report has no score, but a real zero stays a score', () => {
  const failed = { options: { reportScore: 0 }, report: { status: 'failed', total_score: 0, soft_skill: { score: 0 } } };
  assert.equal(interviewScoreOf(failed), null);
  assert.equal(interviewScoreOf({ report: { status: 'success', total_score: 0 } }), 0);
  assert.equal(isInterviewDone('report_failed'), true);
  const stats = interviewAbilityStats([failed, { report: { total_score: 80, soft_skill: { score: 60 } } }]);
  assert.deepEqual([stats.overall.avg, stats.soft.avg], [80, 60]);
  assert.equal(interviewAbilityStats([failed]).overall, null);
});

test('equal scores share a rank', () => {
  assert.deepEqual(ranksOf([90, 90, 70]), [1, 1, 3]);
});

test('cumulative funnel counts everyone who reached each stage including archived candidates', () => {
  const pipeline = { screening: false, aiInterview: true, interview: true, offer: true, hired: true };
  const applications = [
    { id: '1', stage: 'ai_interview' },
    { id: '2', stage: 'hired' },
    { id: '3', stage: 'archived' }
  ];
  const logs = [
    { applicationId: '3', fromStage: 'applied', toStage: 'ai_interview' },
    { applicationId: '3', fromStage: 'ai_interview', toStage: 'archived' }
  ];
  assert.deepEqual(cumulativeFunnelOf(applications, logs, pipeline), {
    applied: 3,
    ai_interview: 3,
    interview: 1,
    offer: 1,
    hired: 1
  });
});
