require('dotenv').config();
const mongoose = require('mongoose');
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

const demoGrantName = 'WASH Access Programme';

async function seedDemoData() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/reportpilot');
  const alreadySeeded = await Grant.findOne({ title: demoGrantName });
  if (alreadySeeded) {
    console.log('ReportPilot demo data already exists. No records changed.');
    await mongoose.disconnect();
    return;
  }

  const grants = await Grant.insertMany([
    {
      funder: 'Global Relief Fund',
      title: demoGrantName,
      projectName: 'Safe Water and Hygiene',
      period: 'Q3 2026',
      dueDate: new Date('2026-12-15T12:00:00Z'),
      status: 'At risk',
      profile: 'Results matrix',
      region: 'East Africa',
      readiness: 72
    },
    {
      funder: 'Regional Development Partnership',
      title: 'Community Water Systems',
      projectName: 'Rural Water Access',
      period: 'Q3 2026',
      dueDate: new Date('2026-12-28T12:00:00Z'),
      status: 'On track',
      profile: 'Logframe interim report',
      region: 'Horn of Africa',
      readiness: 86
    },
    {
      funder: 'Horizon Foundation',
      title: 'Hygiene in Schools',
      projectName: 'School Health Programme',
      period: 'Q3 2026',
      dueDate: new Date('2027-01-12T12:00:00Z'),
      status: 'On track',
      profile: 'Narrative update',
      region: 'Great Lakes',
      readiness: 91
    }
  ]);
  const mainGrant = grants[0];
  const officeDocs = await Office.insertMany([
    { name: 'Kosti field office', country: 'Sudan', expectedCadenceDays: 7, projectArea: 'White Nile' },
    { name: 'Gulu field office', country: 'Uganda', expectedCadenceDays: 7, projectArea: 'Northern Uganda' },
    { name: 'Garissa field office', country: 'Kenya', expectedCadenceDays: 7, projectArea: 'North Eastern Kenya' }
  ]);

  const indicatorData = [
    { code: 'HH-WATER', name: 'Households with improved water access', unit: 'households', target: 1200, baseline: 620 },
    { code: 'PEOPLE-HYGIENE', name: 'People trained in hygiene practices', unit: 'people', target: 1800, baseline: 900 },
    { code: 'WATER-POINTS', name: 'Water points functional after 90 days', unit: 'water points', target: 80, baseline: 52 },
    { code: 'SCHOOL-KITS', name: 'Schools receiving hygiene kits', unit: 'schools', target: 45, baseline: 28 },
    { code: 'WASH-COMMITTEES', name: 'Active community WASH committees', unit: 'committees', target: 30, baseline: 18 }
  ];
  const indicatorSets = [];
  for (const grant of grants) {
    indicatorSets.push(await Indicator.insertMany(indicatorData.map((item) => ({ ...item, grantId: grant._id }))));
  }

  const submissions = [];
  const now = new Date();
  for (const [grantIndex, grant] of grants.entries()) {
    for (const [indicatorIndex, indicator] of indicatorSets[grantIndex].entries()) {
      for (let index = 0; index < 20; index += 1) {
        const office = officeDocs[index % officeDocs.length];
        const silentOffice = grantIndex === 0 && office.name === 'Kosti field office';
        const submissionDate = new Date(now.getTime() - (silentOffice ? 10 : (index % 6) + 1) * 24 * 60 * 60 * 1000);
        const entry = {
          sourceId: `demo-${grantIndex + 1}-${indicator.code.toLowerCase()}-${String(index + 1).padStart(3, '0')}`,
          grantId: grant._id,
          indicatorCode: indicator.code,
          office: office.name,
          submittedAt: submissionDate,
          enumeratorId: `enum-${String((index % 8) + 1).padStart(2, '0')}`,
          value: 1,
          ageBand: ['under-18', '18-35', '36-plus'][index % 3],
          sex: index % 2 === 0 ? 'female' : 'male',
          location: office.projectArea,
          durationSeconds: 95 + (index % 240),
          outsideProjectArea: false,
          qualityFlags: []
        };
        if (grantIndex === 0 && indicatorIndex === 0 && index === 9) entry.ageBand = '';
        if (grantIndex === 0 && indicatorIndex === 0 && index === 17) entry.sex = '';
        if (grantIndex === 0 && indicatorIndex === 0 && index === 7) entry.durationSeconds = 12;
        if (grantIndex === 0 && indicatorIndex === 0 && index === 11) entry.outsideProjectArea = true;
        if (grantIndex === 0 && indicatorIndex === 0 && index === 14) entry.value = 12;
        if (grantIndex === 0 && indicatorIndex === 0 && index === 18) {
          entry.sourceId = `demo-1-${indicator.code.toLowerCase()}-018`;
          entry.qualityFlags = ['duplicate'];
        }
        submissions.push(entry);
      }
    }
  }
  await Submission.insertMany(submissions);
  await Office.updateOne({ _id: officeDocs[0]._id }, { lastSubmissionAt: new Date(now.getTime() - 10 * 86400000) });
  await Office.updateOne({ _id: officeDocs[1]._id }, { lastSubmissionAt: new Date(now.getTime() - 2 * 86400000) });
  await Office.updateOne({ _id: officeDocs[2]._id }, { lastSubmissionAt: new Date(now.getTime() - 1 * 86400000) });

  const sampleIssues = [
    {
      grantId: mainGrant._id,
      type: 'missing-cadence',
      severity: 'High',
      office: officeDocs[0].name,
      title: 'No submissions in the last reporting week',
      description: 'The expected 7-day reporting cadence has passed without a new submission.',
      affectedRecords: []
    },
    {
      grantId: mainGrant._id,
      type: 'duplicate',
      severity: 'High',
      office: officeDocs[0].name,
      title: 'Duplicate submission detected',
      description: 'A Kobo source ID appears more than once in the imported data.',
      affectedRecords: ['demo-1-hh-water-018']
    },
    {
      grantId: mainGrant._id,
      type: 'missing-field',
      severity: 'Medium',
      office: officeDocs[0].name,
      title: 'Required disaggregation is missing',
      description: 'A recent submission is missing the age band required for this indicator.',
      affectedRecords: ['demo-1-hh-water-010']
    },
    {
      grantId: mainGrant._id,
      type: 'outlier',
      severity: 'Medium',
      office: officeDocs[2].name,
      title: 'Value needs a second look',
      description: 'A recorded value is unusually high for a single submission and should be checked against its source.',
      affectedRecords: ['demo-1-hh-water-015']
    },
    {
      grantId: mainGrant._id,
      type: 'suspicious-speed',
      severity: 'Medium',
      office: officeDocs[1].name,
      title: 'Submission completed unusually quickly',
      description: 'One synthetic submission took less than 20 seconds to complete.',
      affectedRecords: ['demo-1-hh-water-008']
    },
    {
      grantId: mainGrant._id,
      type: 'outside-area',
      severity: 'High',
      office: officeDocs[2].name,
      title: 'Location is outside the project area',
      description: 'One submission is flagged for a location check.',
      affectedRecords: ['demo-1-hh-water-012']
    }
  ];
  await Issue.insertMany(sampleIssues);

  await Message.insertMany([
    {
      grantId: mainGrant._id,
      purpose: 'Missing data request',
      office: officeDocs[0].name,
      subject: 'Q3 WASH reporting data needed',
      body: 'Hello, our Q3 review shows that the latest household water access submissions are missing. Please confirm whether your team has data to share, or let us know what is blocking submission. No beneficiary names or personal details are included in this request.',
      status: 'Proposed'
    },
    {
      grantId: mainGrant._id,
      purpose: 'Data clarification',
      office: officeDocs[1].name,
      subject: 'Age-band clarification for a WASH record',
      body: 'Hello, one recent WASH submission is missing its age-band disaggregation. Could you verify the source record and update the value if it is available? Please do not send beneficiary names by email.',
      status: 'Proposed'
    }
  ]);

  await AuditLog.create({
    actor: 'System',
    action: 'demo_data_seeded',
    entityType: 'Grant',
    entityId: String(mainGrant._id),
    details: { synthetic: true, submissionCount: submissions.length, grantCount: grants.length }
  });
  console.log(`Seeded ${grants.length} synthetic grants, ${submissions.length} submissions, ${indicatorData.length * grants.length} indicators, ${sampleIssues.length} issues, and 2 proposed messages.`);
  await mongoose.disconnect();
}

if (require.main === module) {
  seedDemoData().catch(async (error) => {
    console.error('Demo data seeding failed:', error);
    await mongoose.disconnect().catch(() => {});
    process.exitCode = 1;
  });
}

module.exports = { seedDemoData };
