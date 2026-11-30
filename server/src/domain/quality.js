function detectQualityIssues({ offices, submissions, now = new Date() }) {
  const issues = [];

  for (const office of offices) {
    const configuredCadence = Number(office.expectedCadenceDays);
    const cadenceDays = Number.isFinite(configuredCadence) && configuredCadence > 0
      ? configuredCadence
      : 7;
    const cutoff = now.getTime() - cadenceDays * 24 * 60 * 60 * 1000;
    const recent = submissions.some((row) => {
      if (row.office !== office.name) return false;
      const submittedAt = new Date(row.submittedAt).getTime();
      return Number.isFinite(submittedAt) && submittedAt >= cutoff && submittedAt <= now.getTime();
    });
    if (!recent) {
      issues.push({
        type: 'missing-cadence',
        severity: 'High',
        office: office.name,
        title: 'No submissions in the expected reporting window',
        description: `The expected ${cadenceDays}-day reporting cadence has passed without a new submission.`,
        affectedRecords: []
      });
    }
  }

  const sourceIds = new Set();
  for (const row of submissions) {
    if (sourceIds.has(row.sourceId)) {
      issues.push({
        type: 'duplicate',
        severity: 'High',
        office: row.office,
        title: 'Duplicate submission detected',
        description: `Submission ${row.sourceId} appears more than once in the imported data.`,
        affectedRecords: [row.sourceId]
      });
    }
    sourceIds.add(row.sourceId);

    if (Number(row.value) < 0 || !Number.isFinite(Number(row.value))) {
      issues.push({
        type: 'impossible-value',
        severity: 'High',
        office: row.office,
        title: 'Value is outside the valid range',
        description: 'The submitted value must be a non-negative number.',
        affectedRecords: [row.sourceId]
      });
    } else if (Number(row.value) > 10) {
      issues.push({
        type: 'outlier',
        severity: 'Medium',
        office: row.office,
        title: 'Value needs a second look',
        description: 'This value is unusually high for a single submission and should be checked against its source.',
        affectedRecords: [row.sourceId]
      });
    }

    if (!row.ageBand || !row.sex) {
      issues.push({
        type: 'missing-field',
        severity: 'Medium',
        office: row.office,
        title: 'Required disaggregation is missing',
        description: `Submission ${row.sourceId} is missing ${!row.ageBand && !row.sex ? 'age band and sex' : !row.ageBand ? 'age band' : 'sex'}.`,
        affectedRecords: [row.sourceId]
      });
    }

    if (Number(row.durationSeconds) > 0 && Number(row.durationSeconds) < 20) {
      issues.push({
        type: 'suspicious-speed',
        severity: 'Medium',
        office: row.office,
        title: 'Submission completed unusually quickly',
        description: `Submission ${row.sourceId} took less than 20 seconds to complete.`,
        affectedRecords: [row.sourceId]
      });
    }

    if (row.outsideProjectArea) {
      issues.push({
        type: 'outside-area',
        severity: 'High',
        office: row.office,
        title: 'Location is outside the project area',
        description: `Submission ${row.sourceId} is flagged for a location check.`,
        affectedRecords: [row.sourceId]
      });
    }
  }

  return issues;
}

module.exports = { detectQualityIssues };
