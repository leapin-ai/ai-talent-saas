const test = require('node:test');
const assert = require('node:assert/strict');
const {
  aiLevelToNum,
  mapLevelConfidence,
  buildPersonAnalysis,
  buildRolePreview,
  buildPositionOutlook,
  buildPositionTasks,
  buildRoleActionMix
} = require('../../libs/utils/readiness-report-map');

test('aiLevelToNum 识别 A1–A5 与 unknown', () => {
  assert.equal(aiLevelToNum('A3'), 3);
  assert.equal(aiLevelToNum('a1'), 1);
  assert.equal(aiLevelToNum(4), 4);
  assert.equal(aiLevelToNum('unknown'), 0);
  assert.equal(aiLevelToNum(null), 0);
});

test('mapLevelConfidence 按 0.45 / 0.8 分档', () => {
  assert.equal(mapLevelConfidence(0), 'low');
  assert.equal(mapLevelConfidence(0.45), 'low');
  assert.equal(mapLevelConfidence(0.46), 'medium');
  assert.equal(mapLevelConfidence(0.79), 'medium');
  assert.equal(mapLevelConfidence(0.8), 'high');
  assert.equal(mapLevelConfidence(1), 'high');
  assert.equal(mapLevelConfidence('high'), 'high');
  assert.equal(mapLevelConfidence(null), null);
});

test('buildPersonAnalysis 用 forecast+assess 生成 skills；缺口与指标只取报告原文，不反推', () => {
  const analysis = buildPersonAnalysis({
    report: {
      result: {
        readiness_score: 50,
        where_they_stand: 'stand',
        months_to_close: 2,
        critical_gaps: 3,
        at_or_above: 4,
        priority_gaps: [{ title: '报告缺口', current: 1, required: 3 }]
      }
    },
    assess: {
      result: {
        tasks: [
          {
            task_id: 't1',
            task: 'Develop HR strategy',
            ai_level: 'A1',
            level_confidence: 0.82,
            evidence: [{ title: 'e1', source: 'questionnaire', summary: 'x' }]
          },
          { task_id: 't2', task: 'Lead HR planning', ai_level: 'unknown', level_confidence: 0.3 }
        ]
      }
    },
    forecast: {
      result: {
        tasks: [
          {
            task_id: 't1',
            task: 'Develop HR strategy',
            expected_ai_level: 'A3',
            importance_now: 4,
            importance_year: 4,
            change: 'Stable',
            evidence: [
              { title: 'e1', source: 'questionnaire', summary: 'x' },
              { title: '预测依据', source: 'forecast', summary: '任务预测证据' }
            ]
          },
          {
            task_id: 't2',
            task: 'Lead HR planning',
            expected_ai_level: 'A2',
            importance_now: 3,
            importance_year: 3,
            change: 'Increasing',
            evidence: [{ title: '仅预测', source: 'forecast', summary: 'y' }]
          }
        ]
      }
    }
  });
  assert.equal(analysis.readiness, 50);
  assert.equal(analysis.summary, 'stand');
  assert.equal(analysis.skills.length, 2);
  assert.deepEqual(
    analysis.skills.map(item => ({ name: item.name, current: item.current, required: item.required, status: item.status, confidence: item.confidence })),
    [
      { name: 'Develop HR strategy', current: 1, required: 3, status: 'critical', confidence: 'high' },
      // assess=unknown → current=0，仍按等级差记 critical（两边都有目标等级）
      { name: 'Lead HR planning', current: 0, required: 2, status: 'critical', confidence: 'low' }
    ]
  );
  // 有评估证据时仍叠加 forecast tasks[].evidence，重复项去重
  assert.deepEqual(analysis.skills[0].evidence, [
    { title: 'e1', summary: 'x', source: 'questionnaire' },
    { title: '预测依据', summary: '任务预测证据', source: 'forecast' }
  ]);
  assert.deepEqual(analysis.skills[1].evidence, [{ title: '仅预测', summary: 'y', source: 'forecast' }]);
  assert.equal(analysis.priorityGaps.length, 1);
  assert.equal(analysis.priorityGaps[0].title, '报告缺口');
  assert.equal(analysis.metrics.monthsToClose, 2);
  assert.equal(analysis.metrics.criticalGaps, 3);
  assert.equal(analysis.metrics.atOrAbove, 4);
});

test('buildRolePreview 把 forecast 与 role_report 转成 RoleInsights 结构', () => {
  const role = buildRolePreview({
    report: {
      result: {
        headline: 'h',
        what_drives_success_now: 'now',
        how_the_role_is_changing: 'change',
        impact_score: 72.4,
        workforce_strategy: [{ action: 'BUILD', title: 'Hire', detail: 'd', score: 9.5 }]
      }
    },
    forecast: {
      result: {
        tasks: [
          {
            task_id: 't1',
            task: 'Develop HR strategy',
            importance_now: 4,
            importance_year: 5,
            value: 4,
            investment: 2,
            prediction_confidence: 0.9,
            change: 'Increasing',
            ai_exposure: 'high',
            evidence: []
          }
        ]
      }
    }
  });
  assert.equal(role.verdict.summary, 'h');
  assert.equal(role.verdict.today, 'now');
  assert.equal(role.verdict.impactScore, 72.4);
  assert.equal(role.skills[0].change, 'enhanced');
  assert.equal(role.skills[0].importanceNow, 4);
  assert.equal(role.skills[0].value, 4);
  assert.equal(role.skills[0].investment, 2);
  assert.equal(role.skills[0].confidence, 'high');
  assert.equal(role.strategies[0].action, 'BUILD');
  assert.equal(role.strategies[0].score, 9.5);
  const outlook = buildPositionOutlook({ result: { headline: 'h', what_drives_success_now: 'now', how_the_role_is_changing: 'f', impact_score: 55 } });
  assert.deepEqual(outlook.drivesSuccessNow, ['now']);
  assert.equal(outlook.impactScore, 55);
});

test('buildPositionOutlook / buildRolePreview 保留 skill_change 供 Skills change 流图', () => {
  const report = {
    result: {
      headline: 'h',
      skill_change: [
        {
          task_id: 't1',
          task: '筛简历',
          edges: [
            {
              shift: 'replace',
              coaching_note: '加强人机协作复核',
              skill_today: { name: '人工筛简历', category: 'tooling' },
              skill_future: { name: '复核AI预筛', category: 'tooling' }
            }
          ]
        }
      ]
    }
  };
  const outlook = buildPositionOutlook(report);
  assert.equal(outlook.skillChange.length, 1);
  assert.equal(outlook.skillChange[0].taskId, 't1');
  assert.equal(outlook.skillChange[0].edges[0].skillFuture.name, '复核AI预筛');
  assert.equal(outlook.skillChange[0].edges[0].coachingNote, '加强人机协作复核');
  const role = buildRolePreview({ report });
  assert.deepEqual(role.skillChange, outlook.skillChange);
});

test('buildRolePreview / outlook 映射 action_mix', () => {
  const report = {
    result: {
      headline: 'h',
      action_mix: [
        { type: 'upskill', primary_count: 2, score: 17.5, common_traits: '工具判断' },
        { type: 'reskill', primary_count: 1, score: 12, common_traits: '' },
        { type: 'move', primary_count: 0, score: 0, common_traits: '' }
      ]
    }
  };
  const preview = buildRolePreview({ report, forecast: { result: { tasks: [] } } });
  assert.equal(preview.actionMix.length, 3);
  assert.equal(preview.actionMix[0].primaryCount, 2);
  assert.equal(preview.actionMix[0].commonTraits, '工具判断');
  const outlook = buildPositionOutlook(report);
  assert.equal(outlook.actionMix.length, 3);
  assert.equal(buildRoleActionMix(report).length, 3);
});

test('buildPersonAnalysis 映射 /person/report.key_skill_gaps（snake_case）供关键技能变化展示 name', () => {
  const analysis = buildPersonAnalysis({
    report: {
      result: {
        readiness_score: 52,
        key_skill_gaps: [
          {
            rank: 1,
            name: '复核AI简历预筛工具',
            category: 'tool',
            skill_now: ['操作申请人追踪系统'],
            skill_future: '复核AI简历预筛工具',
            primary_task: '复核AI预筛后的候选人简历',
            score: 10.56
          }
        ]
      }
    },
    assess: { result: { tasks: [] } },
    forecast: { result: { tasks: [] } }
  });
  assert.equal(analysis.keySkillGaps.length, 1);
  assert.equal(analysis.keySkillGaps[0].name, '复核AI简历预筛工具');
  assert.equal(analysis.keySkillGaps[0].skillFuture, '复核AI简历预筛工具');
  assert.deepEqual(analysis.keySkillGaps[0].skillNow, ['操作申请人追踪系统']);
  assert.equal(analysis.keySkillGaps[0].primaryTask, '复核AI预筛后的候选人简历');
});

test('buildPersonAnalysis 保留 recommended_actions.cta_url（仅 http/https）', () => {
  const analysis = buildPersonAnalysis({
    report: {
      result: {
        recommended_actions: [
          { rank: 1, type: 'upskill', title: '学预筛', cta: '去学习', cta_url: ' https://example.com/course ' },
          { rank: 2, type: 'move', title: '看机会', cta: '查看', cta_url: 'javascript:alert(1)' },
          { rank: 3, type: 'coach', title: '找教练', cta: '预约' }
        ]
      }
    },
    assess: { result: { tasks: [] } },
    forecast: { result: { tasks: [] } }
  });
  const [first, second, third] = analysis.recommendedActions;
  assert.equal(first.cta, '去学习');
  assert.equal(first.ctaUrl, 'https://example.com/course');
  assert.equal(second.cta, '查看');
  assert.equal('ctaUrl' in second, false);
  assert.equal('ctaUrl' in third, false);
  assert.equal(analysis.developmentPlan.recommendedActions[0].ctaUrl, 'https://example.com/course');
});

test('buildPositionTasks 须把 forecast.ai_exposure 写入 aiExposure 与 detail.aiExposure', () => {
  const tasks = buildPositionTasks({
    result: {
      tasks: [
        {
          task_id: 't1',
          task: 'Publish jobs',
          importance_now: 4,
          importance_year: 4,
          value: 5,
          investment: 3,
          prediction_confidence: 'medium',
          change: 'Stable',
          ai_exposure: 'high',
          evidence: []
        },
        { task_id: 't2', task: 'Screen resumes', importance_now: 3, importance_year: 3, change: 'Stable', ai_exposure: 'low', evidence: [] }
      ]
    }
  });
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].aiExposure, 'high');
  assert.equal(tasks[0].detail.aiExposure, 'high');
  assert.equal(tasks[0].detail.value, 5);
  assert.equal(tasks[0].detail.investment, 3);
  assert.equal(tasks[0].confidence, 'medium');
  assert.equal(tasks[1].aiExposure, 'low');
  assert.equal(tasks[1].detail.aiExposure, 'low');
});

test('buildPositionTasks 保留 forecast 的 0–100 value / investment，不压成 1–5', () => {
  const tasks = buildPositionTasks({
    result: {
      tasks: [
        {
          task_id: 't1',
          task: 'Maintain key client relationships',
          value: 70,
          investment: 53,
          prediction_confidence: 0.9,
          change: 'Stable',
          ai_exposure: 'high',
          evidence: []
        }
      ]
    }
  });
  assert.equal(tasks[0].detail.value, 70);
  assert.equal(tasks[0].detail.investment, 53);
  assert.equal(tasks[0].confidence, 'high');
});
