const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateIndicator, groundingCheck, percentageAchieved } = require('../src/domain/indicators');
const { detectQualityIssues } = require('../src/domain/quality');
const { runAutomation } = require('../src/domain/automation');

test('indicator calculation excludes duplicate rows and keeps disaggregations', () => {
  const result = calculateIndicator([
    { sourceId: 'a', office: 'North', value: 2, ageBand: '18-35', sex: 'female', qualityFlags: [] },
    { sourceId: 'b', office: 'South', value: 3, ageBand: '36-plus', sex: 'male', qualityFlags: [] },
    { sourceId: 'c', office: 'South', value: 3, ageBand: '36-plus', sex: 'male', qualityFlags: ['duplicate'] }
  ]);
  assert.equal(result.actual, 5);
  assert.equal(result.byOffice.North, 2);
  assert.equal(result.byAgeBand['18-35'], 2);
  assert.deepEqual(result.sourceSubmissionIds, ['a', 'b']);
});

test('achievement percentage handles zero targets', () => {
  assert.equal(percentageAchieved(25, 100), 25);
  assert.equal(percentageAchieved(25, 0), 0);
});

test('grounding rejects figures that are not in the verified set', () => {
  assert.deepEqual(groundingCheck('Recorded 12 households against 30.', [12, 30]), { passed: true, unverified: [] });
  assert.deepEqual(groundingCheck('Recorded 13 households against 30.', [12, 30]), { passed: false, unverified: ['13'] });
});

test('quality checks find cadence gaps, bad values, missing fields, and suspicious duration', () => {
  const now = new Date('2026-11-24T00:00:00Z');
  const issues = detectQualityIssues({
    now,
    offices: [{ name: 'North', expectedCadenceDays: 7 }, { name: 'South', expectedCadenceDays: 7 }],
    submissions: [
      { sourceId: 'a', office: 'North', submittedAt: '2026-11-23', value: -1, ageBand: '', sex: 'female', durationSeconds: 10 },
      { sourceId: 'b', office: 'North', submittedAt: '2026-11-23', value: 1, ageBand: '18-35', sex: 'male', durationSeconds: 100 }
    ]
  });
  assert.ok(issues.some((issue) => issue.type === 'missing-cadence' && issue.office === 'South'));
  assert.ok(issues.some((issue) => issue.type === 'impossible-value'));
  assert.ok(issues.some((issue) => issue.type === 'missing-field'));
  assert.ok(issues.some((issue) => issue.type === 'suspicious-speed'));
});

test('quality checks honor each office cadence and ignore future submissions', () => {
  const now = new Date('2026-11-24T00:00:00Z');
  const issues = detectQualityIssues({
    now,
    offices: [
      { name: 'Daily', expectedCadenceDays: 1 },
      { name: 'Weekly', expectedCadenceDays: 7 },
      { name: 'Invalid', expectedCadenceDays: 0 }
    ],
    submissions: [
      { sourceId: 'daily', office: 'Daily', submittedAt: '2026-11-22T00:00:00Z', value: 1, ageBand: '18-35', sex: 'female' },
      { sourceId: 'weekly', office: 'Weekly', submittedAt: '2026-11-20T00:00:00Z', value: 1, ageBand: '18-35', sex: 'female' },
      { sourceId: 'future', office: 'Invalid', submittedAt: '2026-12-01T00:00:00Z', value: 1, ageBand: '18-35', sex: 'female' }
    ]
  });

  assert.ok(issues.some((issue) => issue.type === 'missing-cadence' && issue.office === 'Daily'));
  assert.ok(!issues.some((issue) => issue.type === 'missing-cadence' && issue.office === 'Weekly'));
  assert.ok(issues.some((issue) => issue.type === 'missing-cadence' && issue.office === 'Invalid'));
  assert.match(issues.find((issue) => issue.type === 'missing-cadence' && issue.office === 'Invalid').description, /7-day/);
});

test('automation refreshes every grant, runs quality checks, and records the outcome', async () => {
  const refreshed = [];
  const auditEvents = [];
  const grants = [{ _id: 'grant-1' }, { _id: 'grant-2' }];

  const result = await runAutomation({
    actor: 'Agent',
    grants,
    refreshIndicatorTotals: async (grantId) => refreshed.push(grantId),
    runQualityChecks: async () => ({ findings: 4, created: 2 }),
    writeAudit: async (...entry) => auditEvents.push(entry)
  });

  assert.deepEqual(refreshed, ['grant-1', 'grant-2']);
  assert.deepEqual(result, { grantsProcessed: 2, findings: 4, created: 2 });
  assert.deepEqual(auditEvents, [[
    'automation_run_completed',
    'System',
    '',
    { grantsProcessed: 2, qualityFindings: 4, newIssues: 2 },
    'Agent'
  ]]);
});

test('scheduler automation records a system tick and does not hide processing errors', async () => {
  const auditEvents = [];

  await assert.rejects(runAutomation({
    actor: 'System',
    grants: [{ _id: 'grant-1' }],
    refreshIndicatorTotals: async () => { throw new Error('Indicator refresh failed.'); },
    runQualityChecks: async () => ({ findings: 0, created: 0 }),
    writeAudit: async (...entry) => auditEvents.push(entry)
  }), /Indicator refresh failed/);
  assert.deepEqual(auditEvents, []);

  const result = await runAutomation({
    actor: 'System',
    grants: [],
    refreshIndicatorTotals: async () => {},
    runQualityChecks: async () => ({ findings: 0, created: 0 }),
    writeAudit: async (...entry) => auditEvents.push(entry)
  });

  assert.deepEqual(result, { grantsProcessed: 0, findings: 0, created: 0 });
  assert.equal(auditEvents[0][0], 'daily_tick_completed');
  assert.equal(auditEvents[0][4], 'System');
});
