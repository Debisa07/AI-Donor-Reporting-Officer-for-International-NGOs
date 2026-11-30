const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const { Document, HeadingLevel, Packer, Paragraph, TextRun } = require('docx');
const PDFDocument = require('pdfkit');
const {
  Grant,
  Indicator,
  Office,
  Submission,
  Issue,
  Message,
  Report,
  AuditLog
} = require('./models');
const { calculateIndicator, groundingCheck, percentageAchieved } = require('./domain/indicators');
const { detectQualityIssues } = require('./domain/quality');
const { runAutomation } = require('./domain/automation');
const { draftWithGemini } = require('./ai');
const { createDemoIntegrationPreview, getIntegrationStatuses, testKoboConnection } = require('./integrations');
const { isDemoAccessRequired, matchesDemoPassphrase, requireDemoAccess } = require('./auth');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const allowedCsvColumns = new Set([
  'sourceId', 'indicatorCode', 'office', 'submittedAt', 'value',
  'ageBand', 'sex', 'location', 'durationSeconds', 'outsideProjectArea'
]);
const publicPaths = new Set(['/health', '/auth/status', '/auth/login', '/webhooks/kobo', '/internal/tick']);

router.use((req, res, next) => {
  if (publicPaths.has(req.path)) return next();
  return requireDemoAccess(req, res, next);
});

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

async function writeAudit(action, entityType, entityId, details = {}, actor = 'User') {
  await AuditLog.create({ actor, action, entityType, entityId: String(entityId || ''), details });
}

function getAllowedNumbers(indicators, period) {
  const numbers = [3, ...String(period).match(/\d+/g)?.map(Number) || []];
  for (const item of indicators) {
    numbers.push(item.actual, item.target, item.percentageAchieved, item.validatedSubmissionCount);
    numbers.push(...(String(item.name).match(/\d+(?:,\d{3})*(?:\.\d+)?/g) || []).map((value) => Number(value.replace(/,/g, ''))));
  }
  return numbers.filter(Number.isFinite);
}

async function refreshIndicatorTotals(grantId) {
  const indicators = await Indicator.find({ grantId });
  for (const indicator of indicators) {
    const submissions = await Submission.find({ grantId, indicatorCode: indicator.code }).lean();
    const calculated = calculateIndicator(submissions);
    indicator.actual = calculated.actual;
    indicator.disaggregations = {
      byOffice: calculated.byOffice,
      byAgeBand: calculated.byAgeBand,
      bySex: calculated.bySex
    };
    indicator.sourceSubmissionIds = calculated.sourceSubmissionIds;
    await indicator.save();
  }
}

async function buildIndicatorContext(grantId) {
  const indicators = await Indicator.find({ grantId }).lean();
  return Promise.all(indicators.map(async (indicator) => {
    const submissions = await Submission.find({ grantId, indicatorCode: indicator.code }).lean();
    const calculation = calculateIndicator(submissions);
    return {
      ...indicator,
      actual: calculation.actual,
      percentageAchieved: percentageAchieved(calculation.actual, indicator.target),
      validatedSubmissionCount: calculation.sourceSubmissionIds.length,
      sourceSubmissionIds: calculation.sourceSubmissionIds,
      disaggregations: {
        byOffice: calculation.byOffice,
        byAgeBand: calculation.byAgeBand,
        bySex: calculation.bySex
      }
    };
  }));
}

async function runQualityChecks() {
  const [offices, grants] = await Promise.all([Office.find().lean(), Grant.find().lean()]);
  const findings = [];
  for (const grant of grants) {
    const submissions = await Submission.find({ grantId: grant._id }).lean();
    findings.push(...detectQualityIssues({ offices, submissions }).map((finding) => ({ ...finding, grantId: grant._id })));
  }
  let created = 0;
  for (const finding of findings) {
    const duplicate = await Issue.findOne({
      grantId: finding.grantId,
      type: finding.type,
      office: finding.office,
      status: 'Open',
      ...(finding.affectedRecords[0] ? { affectedRecords: finding.affectedRecords[0] } : {})
    });
    if (!duplicate) {
      await Issue.create(finding);
      created += 1;
    }
  }
  return { findings: findings.length, created };
}

async function runReportPilotAutomation(actor) {
  const grants = await Grant.find();
  return runAutomation({
    actor,
    grants,
    refreshIndicatorTotals,
    runQualityChecks,
    writeAudit
  });
}

router.get('/health', asyncRoute(async (_req, res) => {
  res.json({ status: 'ok', service: 'reportpilot-api', database: 'connected', timestamp: new Date().toISOString() });
}));

router.get('/auth/status', (_req, res) => {
  res.json({ required: isDemoAccessRequired(), mode: process.env.INTEGRATION_MODE === 'mock' ? 'mock' : 'unconfigured' });
});

router.post('/auth/login', (req, res) => {
  const expected = process.env.DEMO_ACCESS_PASSWORD;
  if (!expected) return res.status(409).json({ error: 'Demo access password is not configured on the API.' });
  if (!matchesDemoPassphrase(req.body?.password, expected)) {
    return res.status(401).json({ error: 'Incorrect demo access password.' });
  }
  res.json({ authenticated: true });
});

router.get('/integrations', asyncRoute(async (_req, res) => {
  res.json({
    mode: process.env.INTEGRATION_MODE === 'mock' ? 'mock' : 'unconfigured',
    integrations: getIntegrationStatuses({
      mode: process.env.INTEGRATION_MODE,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      koboConfigured: Boolean(process.env.KOBO_API_TOKEN)
    })
  });
}));

router.post('/integrations/kobo/test', asyncRoute(async (_req, res) => {
  const result = await testKoboConnection({
    token: process.env.KOBO_API_TOKEN,
    baseUrl: process.env.KOBO_API_URL || 'https://kf.kobotoolbox.org'
  });
  await writeAudit('kobo_api_connection_tested', 'Integration', 'kobo', {
    simulated: false,
    connected: true
  }, 'System');
  res.json(result);
}));

router.post('/integrations/:provider/demo-test', asyncRoute(async (req, res) => {
  if (process.env.INTEGRATION_MODE !== 'mock') {
    return res.status(409).json({ error: 'Demo integration tests require INTEGRATION_MODE=mock.' });
  }
  const [grants, indicators] = await Promise.all([
    Grant.find().sort({ dueDate: 1 }).lean(),
    Indicator.find().lean()
  ]);
  let preview;
  try {
    preview = createDemoIntegrationPreview(req.params.provider, { grants, indicators });
  } catch (error) {
    return res.status(404).json({ error: error.message });
  }
  await writeAudit('demo_integration_tested', 'Integration', req.params.provider, {
    simulated: true,
    summary: preview.summary
  }, 'System');
  res.json(preview);
}));

router.get('/dashboard', asyncRoute(async (_req, res) => {
  const [grantRecords, openIssueRecords, pendingMessages, reportRecords, reports, recentActivity] = await Promise.all([
    Grant.find().sort({ dueDate: 1 }).lean(),
    Issue.find({ status: 'Open' }).select('grantId').lean(),
    Message.find({ status: 'Proposed' }).select('grantId').lean(),
    Report.find().select('grantId status').lean(),
    Report.find().sort({ updatedAt: -1 }).limit(5).populate('grantId', 'title funder period').lean(),
    AuditLog.find().sort({ createdAt: -1 }).limit(8).lean()
  ]);
  const grants = await Promise.all(grantRecords.map(async (grant) => {
    const indicators = await buildIndicatorContext(grant._id);
    const grantIssues = openIssueRecords.filter((issue) => String(issue.grantId) === String(grant._id)).length;
    const grantMessages = pendingMessages.filter((message) => String(message.grantId) === String(grant._id)).length;
    const grantReports = reportRecords.filter((report) => String(report.grantId) === String(grant._id));
    const dataCompleteness = indicators.length
      ? indicators.filter((indicator) => indicator.validatedSubmissionCount > 0).length / indicators.length * 100
      : 0;
    const issueReadiness = Math.max(0, 100 - grantIssues * 12);
    const reportProgress = grantReports.some((report) => report.status === 'Approved' || report.status === 'Sent')
      ? 100
      : grantReports.length ? 65 : 0;
    const approvalReadiness = grantMessages ? 50 : 100;
    const readiness = Math.round(dataCompleteness * 0.35 + issueReadiness * 0.3 + reportProgress * 0.2 + approvalReadiness * 0.15);
    return { ...grant, readiness };
  }));
  const openIssues = openIssueRecords.length;
  const pendingApprovals = pendingMessages.length;
  const averageReadiness = grants.length
    ? Math.round(grants.reduce((sum, grant) => sum + grant.readiness, 0) / grants.length)
    : 0;
  const dueSoon = grants.filter((grant) => {
    const days = (new Date(grant.dueDate).getTime() - Date.now()) / 86400000;
    return days >= 0 && days <= 30;
  }).length;
  res.json({
    metrics: { activeGrants: grants.length, openIssues, pendingApprovals, averageReadiness, dueSoon },
    grants,
    reports,
    recentActivity
  });
}));

router.get('/grants', asyncRoute(async (_req, res) => {
  const grants = await Grant.find().sort({ dueDate: 1 }).lean();
  res.json({ grants });
}));

router.get('/grants/:id/indicators', asyncRoute(async (req, res) => {
  const grant = await Grant.findById(req.params.id).lean();
  if (!grant) return res.status(404).json({ error: 'Grant not found.' });
  const indicators = await buildIndicatorContext(grant._id);
  res.json({ grant, indicators });
}));

router.post('/grants/:id/indicators/recompute', asyncRoute(async (req, res) => {
  const grant = await Grant.findById(req.params.id);
  if (!grant) return res.status(404).json({ error: 'Grant not found.' });
  await refreshIndicatorTotals(grant._id);
  const indicators = await buildIndicatorContext(grant._id);
  await writeAudit('indicators_recomputed', 'Grant', grant._id, { indicatorCount: indicators.length }, 'Agent');
  res.json({ indicators });
}));

router.get('/issues', asyncRoute(async (req, res) => {
  const filter = req.query.status === 'Resolved' ? { status: 'Resolved' } : req.query.status === 'all' ? {} : { status: 'Open' };
  const issues = await Issue.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  const severityRank = { High: 0, Medium: 1, Low: 2 };
  issues.sort((left, right) => severityRank[left.severity] - severityRank[right.severity] || new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
  res.json({ issues });
}));

router.patch('/issues/:id/resolve', asyncRoute(async (req, res) => {
  const issue = await Issue.findByIdAndUpdate(
    req.params.id,
    { status: 'Resolved', resolvedAt: new Date() },
    { new: true, runValidators: true }
  );
  if (!issue) return res.status(404).json({ error: 'Issue not found.' });
  await writeAudit('issue_resolved', 'Issue', issue._id, { office: issue.office, type: issue.type });
  res.json({ issue });
}));

router.post('/issues/:id/draft-message', asyncRoute(async (req, res) => {
  const issue = await Issue.findById(req.params.id);
  if (!issue) return res.status(404).json({ error: 'Issue not found.' });
  if (issue.status !== 'Open') return res.status(409).json({ error: 'Only open issues can create a follow-up draft.' });
  const recordList = issue.affectedRecords.length
    ? ` Affected source record${issue.affectedRecords.length === 1 ? '' : 's'}: ${issue.affectedRecords.join(', ')}.`
    : '';
  const message = await Message.create({
    grantId: issue.grantId,
    purpose: 'Data quality follow-up',
    office: issue.office,
    subject: `Reporting data follow-up: ${issue.office}`,
    body: `Hello, our reporting checks found the following item to verify: ${issue.description}${recordList} Please check the source data and reply with a correction or confirmation. Do not send beneficiary names or other personal details by email.`,
    status: 'Proposed'
  });
  await writeAudit('issue_follow_up_drafted', 'Message', message._id, { issueId: issue._id, office: issue.office }, 'Agent');
  res.status(201).json({ message });
}));

router.post('/issues/run-checks', asyncRoute(async (_req, res) => {
  const result = await runQualityChecks();
  await writeAudit('quality_checks_run', 'Issue', '', { findings: result.findings, newIssues: result.created }, 'Agent');
  res.json(result);
}));

router.post('/automation/run', asyncRoute(async (_req, res) => {
  const result = await runReportPilotAutomation('Agent');
  res.json(result);
}));

router.get('/messages', asyncRoute(async (_req, res) => {
  const messages = await Message.find().sort({ createdAt: -1 }).limit(100).lean();
  res.json({ messages });
}));

router.patch('/messages/:id/approve', asyncRoute(async (req, res) => {
  const message = await Message.findById(req.params.id);
  if (!message) return res.status(404).json({ error: 'Message not found.' });
  if (message.status !== 'Proposed') return res.status(409).json({ error: `Only proposed messages can be approved. Current status: ${message.status}.` });
  message.status = 'Approved';
  message.approvedBy = String(req.body?.approvedBy || 'Reporting officer').slice(0, 120);
  message.approvedAt = new Date();
  await message.save();
  await writeAudit('message_approved', 'Message', message._id, { office: message.office, purpose: message.purpose });
  res.json({ message });
}));

router.patch('/messages/:id/reject', asyncRoute(async (req, res) => {
  const message = await Message.findById(req.params.id);
  if (!message) return res.status(404).json({ error: 'Message not found.' });
  if (message.status !== 'Proposed') return res.status(409).json({ error: `Only proposed messages can be rejected. Current status: ${message.status}.` });
  message.status = 'Rejected';
  await message.save();
  await writeAudit('message_rejected', 'Message', message._id, { office: message.office });
  res.json({ message });
}));

router.post('/messages/:id/send', asyncRoute(async (req, res) => {
  const message = await Message.findById(req.params.id);
  if (!message) return res.status(404).json({ error: 'Message not found.' });
  if (message.status !== 'Approved') return res.status(409).json({ error: 'Approve the message before sending.' });
  if (process.env.INTEGRATION_MODE === 'mock') {
    await writeAudit('message_mock_sent', 'Message', message._id, {
      simulated: true,
      realDelivery: false,
      office: message.office
    }, 'System');
    return res.json({ message, simulated: true, delivered: false });
  }
  if (process.env.GMAIL_SEND_ENABLED !== 'true') {
    return res.status(503).json({ error: 'Gmail is not configured. The approved draft was not sent.' });
  }
  return res.status(501).json({ error: 'Gmail sending is not implemented in this demo. No message was sent.' });
}));

router.get('/reports', asyncRoute(async (_req, res) => {
  const reports = await Report.find().sort({ updatedAt: -1 }).populate('grantId', 'title funder period dueDate').lean();
  res.json({ reports });
}));

router.post('/reports', asyncRoute(async (req, res) => {
  const grant = await Grant.findById(req.body?.grantId);
  if (!grant) return res.status(400).json({ error: 'Choose a valid grant before drafting a report.' });
  if (typeof req.body?.approvedContext === 'string' && req.body.approvedContext.trim()) {
    return res.status(400).json({ error: 'Free-text context is disabled in this demo. Only verified aggregate figures can be sent to Gemini.' });
  }
  const context = await buildIndicatorContext(grant._id);
  const geminiSections = await draftWithGemini({ grant, indicators: context });
  const generatedWith = geminiSections ? 'Gemini 2.5 Flash' : 'deterministic';
  const sourceReferences = context.flatMap((indicator) => indicator.sourceSubmissionIds.slice(0, 12));
  const verifiedResultsDraft = {
    sectionId: 'verified-results',
    title: 'Verified results',
    text: context.map((item) =>
      `During ${grant.period}, the programme recorded ${item.actual} ${item.unit} for ${item.name}, against a target of ${item.target}. This is ${item.percentageAchieved}% of the period target, based on ${item.validatedSubmissionCount} validated submissions.`
    ).join('\n\n'),
    numbersUsed: context.flatMap((item) => [item.actual, item.target, item.percentageAchieved, item.validatedSubmissionCount])
  };
  const drafts = geminiSections ? [...geminiSections] : [verifiedResultsDraft, {
    sectionId: 'data-quality',
    title: 'Data quality and follow-up',
    text: 'The reporting team should review open data-quality issues and confirm missing office submissions before external approval.',
    numbersUsed: []
  }];
  if (geminiSections && !drafts.some((draft) => draft.sectionId === 'verified-results')) {
    drafts.unshift(verifiedResultsDraft);
  }

  const sections = drafts.map((draft, index) => {
    const text = String(draft.text || '');
    const grounding = groundingCheck(text, getAllowedNumbers(context, grant.period));
    return {
      sectionId: String(draft.sectionId || `section-${index + 1}`),
      title: String(draft.title || `Report section ${index + 1}`),
      text,
      status: grounding.passed ? 'Ready' : 'Needs review',
      wordLimit: 250,
      numbersUsed: Array.isArray(draft.numbersUsed) ? draft.numbersUsed.filter(Number.isFinite) : [],
      sourceReferences,
      evidence: draft.sectionId === 'verified-results' ? context.map((item) => ({
        indicatorCode: item.code,
        indicatorName: item.name,
        actual: item.actual,
        target: item.target,
        unit: item.unit,
        formula: item.formula,
        sourceSubmissionIds: item.sourceSubmissionIds
      })) : []
    };
  });
  const allText = sections.map((section) => section.text).join(' ');
  const grounding = groundingCheck(allText, getAllowedNumbers(context, grant.period));
  const openIssues = await Issue.countDocuments({ status: 'Open', grantId: grant._id });
  const compliance = [
    { label: 'Required indicators included', passed: context.length > 0, detail: `${context.length} configured indicators included` },
    { label: 'Narrative within word limit', passed: allText.trim().split(/\s+/).length <= 1000, detail: '1,000-word overall demo limit' },
    { label: 'Open data issues reviewed', passed: openIssues === 0, detail: `${openIssues} open issue${openIssues === 1 ? '' : 's'} remain` }
  ];
  const report = await Report.create({
    grantId: grant._id,
    title: `${grant.title} — ${grant.period}`,
    period: grant.period,
    status: 'Draft',
    sections,
    grounding,
    compliance,
    generatedWith
  });
  await writeAudit('report_drafted', 'Report', report._id, {
    grant: grant.title,
    generatedWith,
    groundingPassed: grounding.passed
  }, 'Agent');
  res.status(201).json({ report });
}));

router.get('/reports/:id', asyncRoute(async (req, res) => {
  const report = await Report.findById(req.params.id).populate('grantId', 'title funder period dueDate profile').lean();
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  res.json({ report });
}));

router.patch('/reports/:id/sections/:sectionId', asyncRoute(async (req, res) => {
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  if (report.status === 'Approved' || report.status === 'Sent') return res.status(409).json({ error: 'Approved or sent reports cannot be edited.' });
  const section = report.sections.find((item) => item.sectionId === req.params.sectionId);
  if (!section) return res.status(404).json({ error: 'Report section not found.' });
  if (typeof req.body?.text !== 'string' || !req.body.text.trim()) return res.status(400).json({ error: 'Section text cannot be empty.' });
  const indicators = await buildIndicatorContext(report.grantId);
  const previous = section.text;
  section.history.push({ text: previous, editedAt: new Date(), editedBy: 'Reporting officer' });
  section.text = req.body.text.trim().slice(0, 12000);
  const checked = groundingCheck(section.text, getAllowedNumbers(indicators, report.period));
  section.status = checked.passed ? 'Ready' : 'Needs review';
  report.grounding = groundingCheck(report.sections.map((item) => item.text).join(' '), getAllowedNumbers(indicators, report.period));
  await report.save();
  await writeAudit('report_section_edited', 'Report', report._id, {
    sectionId: section.sectionId,
    groundingPassed: report.grounding.passed
  });
  res.json({ report });
}));

router.post('/reports/:id/approve', asyncRoute(async (req, res) => {
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  if (report.status !== 'Draft' && report.status !== 'In review') return res.status(409).json({ error: `Report cannot be approved from status ${report.status}.` });
  const indicators = await buildIndicatorContext(report.grantId);
  report.grounding = groundingCheck(report.sections.map((item) => item.text).join(' '), getAllowedNumbers(indicators, report.period));
  if (!report.grounding.passed) return res.status(409).json({ error: 'Grounding check failed. Resolve unverified numbers before approval.', grounding: report.grounding });
  const failedChecks = report.compliance.filter((check) => !check.passed);
  if (failedChecks.length) return res.status(409).json({ error: 'Resolve compliance checks before approval.', compliance: failedChecks });
  report.status = 'Approved';
  report.approvedAt = new Date();
  await report.save();
  await writeAudit('report_approved', 'Report', report._id, { approvedBy: req.body?.approvedBy || 'Reporting officer' });
  res.json({ report });
}));

router.post('/reports/:id/send', asyncRoute(async (req, res) => {
  const report = await Report.findById(req.params.id);
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  if (report.status !== 'Approved') return res.status(409).json({ error: 'Approve the report before sending.' });
  if (process.env.INTEGRATION_MODE === 'mock') {
    await writeAudit('report_mock_sent', 'Report', report._id, {
      simulated: true,
      realDelivery: false
    }, 'System');
    return res.json({ report, simulated: true, delivered: false });
  }
  if (process.env.GMAIL_SEND_ENABLED !== 'true') return res.status(503).json({ error: 'Gmail is not configured. The approved report was not sent.' });
  return res.status(501).json({ error: 'Gmail sending is not implemented in this demo. No report was sent.' });
}));

router.get('/reports/:id/export', asyncRoute(async (req, res) => {
  const report = await Report.findById(req.params.id).populate('grantId', 'title funder period').lean();
  if (!report) return res.status(404).json({ error: 'Report not found.' });
  const format = req.query.format;
  const safeName = report.title.replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
  if (format === 'docx') {
    const children = [
      new Paragraph({ text: report.title, heading: HeadingLevel.TITLE }),
      new Paragraph({ children: [new TextRun({ text: `${report.grantId?.funder || 'Funder'} · ${report.period}`, italics: true })] })
    ];
    for (const section of report.sections) {
      children.push(new Paragraph({ text: section.title, heading: HeadingLevel.HEADING_1 }));
      for (const paragraph of section.text.split(/\n{1,2}/)) {
        if (paragraph.trim()) children.push(new Paragraph({ text: paragraph.trim() }));
      }
    }
    const doc = new Document({ sections: [{ properties: {}, children }] });
    const buffer = await Packer.toBuffer(doc);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName || 'report'}.docx"`);
    return res.send(buffer);
  }
  if (format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName || 'report'}.pdf"`);
    const pdf = new PDFDocument({ margin: 54, size: 'A4' });
    pdf.pipe(res);
    pdf.fontSize(22).text(report.title, { paragraphGap: 10 });
    pdf.fontSize(11).fillColor('#526071').text(`${report.grantId?.funder || 'Funder'} · ${report.period}`);
    for (const section of report.sections) {
      pdf.moveDown(1.3).fillColor('#132238').fontSize(15).text(section.title);
      pdf.moveDown(0.35).fillColor('#283548').fontSize(10.5).text(section.text, { lineGap: 4 });
    }
    pdf.end();
    return;
  }
  res.status(400).json({ error: 'Choose an export format: docx or pdf.' });
}));

router.get('/audit', asyncRoute(async (_req, res) => {
  const activity = await AuditLog.find().sort({ createdAt: -1 }).limit(100).lean();
  res.json({ activity });
}));

router.post('/assistant/chat', asyncRoute(async (req, res) => {
  const prompt = String(req.body?.message || '').trim();
  if (!prompt) return res.status(400).json({ error: 'Write a request for the assistant.' });
  if (prompt.length > 1000) return res.status(413).json({ error: 'Assistant requests must be 1,000 characters or fewer.' });
  const normalized = prompt.toLowerCase();
  if (normalized.includes('gap') || normalized.includes('issue') || normalized.includes('missing')) {
    const issues = await Issue.find({ status: 'Open' }).sort({ severity: 1 }).limit(5).lean();
    return res.json({
      reply: issues.length
        ? `There are ${issues.length} priority issue${issues.length === 1 ? '' : 's'} to review in the current inbox. The highest-priority items are listed below.`
        : 'There are no open data-quality issues in the current inbox.',
      issues: issues.map(({ _id, title, office, severity }) => ({ id: _id, title, office, severity }))
    });
  }
  if (normalized.includes('readiness') || normalized.includes('deadline') || normalized.includes('report')) {
    const grants = await Grant.find().sort({ dueDate: 1 }).limit(3).lean();
    return res.json({
      reply: 'Here is the current report readiness and deadline view. Drafting a report is available from the Reports screen.',
      grants: grants.map(({ _id, title, dueDate, readiness, status }) => ({ id: _id, title, dueDate, readiness, status }))
    });
  }
  return res.json({
    reply: 'I can check reporting readiness, list data gaps, and prepare a report draft. I cannot send a funder report or field-office message without an approved workflow.'
  });
}));

router.post('/uploads/csv', upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a CSV file to upload.' });
  const grant = await Grant.findById(req.body?.grantId || (await Grant.findOne())?._id);
  if (!grant) return res.status(400).json({ error: 'Create or seed a grant before uploading submissions.' });
  let records;
  try {
    records = parse(req.file.buffer, { columns: true, skip_empty_lines: true, trim: true, bom: true, relax_column_count: false });
  } catch (error) {
    return res.status(400).json({ error: `CSV could not be parsed: ${error.message}` });
  }
  if (!records.length) return res.status(400).json({ error: 'CSV contains no submission rows.' });
  const columns = Object.keys(records[0]);
  const unexpected = columns.filter((column) => !allowedCsvColumns.has(column));
  const required = ['sourceId', 'indicatorCode', 'office', 'submittedAt', 'value'];
  const missing = required.filter((column) => !columns.includes(column));
  if (missing.length) return res.status(400).json({ error: `CSV is missing required columns: ${missing.join(', ')}.` });
  if (unexpected.length) return res.status(400).json({
    error: `Unsupported columns: ${unexpected.join(', ')}. Remove personal data and upload only approved aggregate fields.`
  });

  const knownOffices = new Set((await Office.find().distinct('name')));
  const rows = [];
  for (const [index, row] of records.entries()) {
    const value = Number(row.value);
    const submittedAt = new Date(row.submittedAt);
    if (!row.sourceId || !row.indicatorCode || !knownOffices.has(row.office) || !Number.isFinite(value) || Number.isNaN(submittedAt.getTime())) {
      return res.status(400).json({ error: `Row ${index + 2} has an invalid ID, indicator, office, date, or numeric value.` });
    }
    rows.push({
      sourceId: row.sourceId,
      indicatorCode: row.indicatorCode,
      office: row.office,
      submittedAt,
      value,
      ageBand: row.ageBand || '',
      sex: row.sex || '',
      location: row.location || '',
      durationSeconds: row.durationSeconds ? Number(row.durationSeconds) : null,
      outsideProjectArea: row.outsideProjectArea === 'true',
      grantId: grant._id,
      qualityFlags: []
    });
  }
  const inserted = await Submission.insertMany(rows, { ordered: false });
  await refreshIndicatorTotals(grant._id);
  await writeAudit('csv_submissions_imported', 'Grant', grant._id, { rowCount: inserted.length, filename: req.file.originalname });
  res.status(201).json({ imported: inserted.length, grantId: grant._id });
}));

router.post('/webhooks/kobo', asyncRoute(async (req, res) => {
  const expected = process.env.KOBO_WEBHOOK_SECRET;
  if (!expected) return res.status(503).json({ error: 'Kobo webhook is not configured.' });
  if (req.get('x-kobo-secret') !== expected) return res.status(401).json({ error: 'Invalid Kobo webhook credential.' });
  const entries = Array.isArray(req.body?.submissions) ? req.body.submissions : [];
  if (!entries.length || entries.length > 500) return res.status(400).json({ error: 'Provide between 1 and 500 Kobo submissions.' });
  const grant = await Grant.findById(req.body.grantId);
  if (!grant) return res.status(400).json({ error: 'A valid grantId is required.' });
  const offices = new Set(await Office.find().distinct('name'));
  const normalized = entries.map((entry) => {
    if (!entry.sourceId || !entry.indicatorCode || !offices.has(entry.office) || !Number.isFinite(Number(entry.value))) {
      throw Object.assign(new Error('Each Kobo record requires a sourceId, known office, indicatorCode, and numeric value.'), { status: 400 });
    }
    return {
      sourceId: String(entry.sourceId),
      formId: String(entry.formId || 'kobo-form'),
      grantId: grant._id,
      indicatorCode: String(entry.indicatorCode),
      office: String(entry.office),
      submittedAt: new Date(entry.submittedAt || Date.now()),
      enumeratorId: String(entry.enumeratorId || 'pseudonymized-enumerator'),
      value: Number(entry.value),
      ageBand: String(entry.ageBand || ''),
      sex: String(entry.sex || ''),
      location: String(entry.location || ''),
      durationSeconds: Number(entry.durationSeconds) || null,
      outsideProjectArea: Boolean(entry.outsideProjectArea),
      qualityFlags: []
    };
  });
  const inserted = await Submission.insertMany(normalized);
  await refreshIndicatorTotals(grant._id);
  await writeAudit('kobo_submissions_received', 'Grant', grant._id, { rowCount: inserted.length }, 'Agent');
  res.status(201).json({ accepted: inserted.length });
}));

router.post('/internal/tick', asyncRoute(async (req, res) => {
  const secret = process.env.INTERNAL_TICK_SECRET;
  if (!secret) return res.status(503).json({ error: 'Scheduled processing is not configured.' });
  if (req.get('authorization') !== `Bearer ${secret}`) return res.status(401).json({ error: 'Invalid scheduler credential.' });
  const result = await runReportPilotAutomation('System');
  res.json(result);
}));

module.exports = router;
