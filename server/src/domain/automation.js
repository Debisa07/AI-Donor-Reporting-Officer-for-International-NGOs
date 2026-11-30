async function runAutomation({
  actor,
  grants,
  refreshIndicatorTotals,
  runQualityChecks,
  writeAudit
}) {
  for (const grant of grants) {
    await refreshIndicatorTotals(grant._id);
  }

  const quality = await runQualityChecks();
  await writeAudit(
    actor === 'System' ? 'daily_tick_completed' : 'automation_run_completed',
    'System',
    '',
    {
      grantsProcessed: grants.length,
      qualityFindings: quality.findings,
      newIssues: quality.created
    },
    actor
  );

  return { grantsProcessed: grants.length, ...quality };
}

module.exports = { runAutomation };
