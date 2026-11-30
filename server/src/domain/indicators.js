function calculateIndicator(submissions) {
  const valid = submissions.filter((submission) => {
    const value = Number(submission.value);
    return !submission.qualityFlags?.some((flag) =>
      ['duplicate', 'impossible-value', 'outlier', 'outside-area', 'suspicious-speed'].includes(flag)
    ) &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 10 &&
      !submission.outsideProjectArea &&
      !(Number(submission.durationSeconds) > 0 && Number(submission.durationSeconds) < 20);
  });
  const actual = valid.reduce((total, submission) => total + Number(submission.value || 0), 0);
  const byOffice = {};
  const byAgeBand = {};
  const bySex = {};

  for (const submission of valid) {
    byOffice[submission.office] = (byOffice[submission.office] || 0) + Number(submission.value || 0);
    if (submission.ageBand) byAgeBand[submission.ageBand] = (byAgeBand[submission.ageBand] || 0) + Number(submission.value || 0);
    if (submission.sex) bySex[submission.sex] = (bySex[submission.sex] || 0) + Number(submission.value || 0);
  }

  return {
    actual,
    achieved: actual,
    byOffice,
    byAgeBand,
    bySex,
    sourceSubmissionIds: valid.map((submission) => submission.sourceId)
  };
}

function percentageAchieved(actual, target) {
  if (!Number.isFinite(target) || target <= 0) return 0;
  return Math.round((actual / target) * 100);
}

function groundingCheck(text, verifiedValues) {
  const verified = new Set(verifiedValues.map((value) => Number(value).toString()));
  const numericTokens = text.match(/(?<![A-Za-z])\d+(?:,\d{3})*(?:\.\d+)?%?/g) || [];
  const unverified = numericTokens.filter((token) => {
    const normalized = token.replace(/,/g, '').replace(/%$/, '');
    return !verified.has(normalized) && !verified.has(`${normalized}%`);
  });
  return { passed: unverified.length === 0, unverified: [...new Set(unverified)] };
}

module.exports = { calculateIndicator, percentageAchieved, groundingCheck };
