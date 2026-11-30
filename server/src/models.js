const mongoose = require('mongoose');

const { Schema } = mongoose;

const grantSchema = new Schema({
  funder: { type: String, required: true },
  title: { type: String, required: true },
  projectName: { type: String, required: true },
  period: { type: String, required: true },
  dueDate: { type: Date, required: true },
  currency: { type: String, default: 'USD' },
  status: { type: String, enum: ['On track', 'At risk', 'Needs attention'], default: 'On track' },
  profile: { type: String, default: 'Results matrix' },
  region: { type: String, required: true },
  readiness: { type: Number, min: 0, max: 100, default: 0 }
}, { timestamps: true });

const indicatorSchema = new Schema({
  grantId: { type: Schema.Types.ObjectId, ref: 'Grant', required: true, index: true },
  code: { type: String, required: true },
  name: { type: String, required: true },
  unit: { type: String, required: true },
  formula: { type: String, default: 'sum of validated submission values' },
  target: { type: Number, required: true },
  actual: { type: Number, default: 0 },
  baseline: { type: Number, default: 0 },
  frequency: { type: String, default: 'Quarterly' },
  disaggregations: { type: Schema.Types.Mixed, default: {} },
  sourceSubmissionIds: [{ type: String }]
}, { timestamps: true });
indicatorSchema.index({ grantId: 1, code: 1 }, { unique: true });

const officeSchema = new Schema({
  name: { type: String, required: true, unique: true },
  country: { type: String, required: true },
  focalPointEmail: { type: String, default: '' },
  expectedCadenceDays: { type: Number, default: 7 },
  lastSubmissionAt: { type: Date, default: null },
  projectArea: { type: String, default: '' }
}, { timestamps: true });

const submissionSchema = new Schema({
  sourceId: { type: String, required: true },
  formId: { type: String, default: 'demo-wash-form' },
  grantId: { type: Schema.Types.ObjectId, ref: 'Grant', required: true, index: true },
  indicatorCode: { type: String, required: true, index: true },
  office: { type: String, required: true, index: true },
  submittedAt: { type: Date, required: true, index: true },
  enumeratorId: { type: String, default: 'synthetic-enumerator' },
  value: { type: Number, required: true },
  ageBand: { type: String, default: '' },
  sex: { type: String, default: '' },
  location: { type: String, default: '' },
  durationSeconds: { type: Number, default: null },
  outsideProjectArea: { type: Boolean, default: false },
  qualityFlags: [{ type: String }]
}, { timestamps: true });
submissionSchema.index({ grantId: 1, sourceId: 1 });

const issueSchema = new Schema({
  grantId: { type: Schema.Types.ObjectId, ref: 'Grant', index: true },
  type: { type: String, required: true },
  severity: { type: String, enum: ['High', 'Medium', 'Low'], required: true },
  office: { type: String, required: true },
  title: { type: String, required: true },
  description: { type: String, required: true },
  affectedRecords: [{ type: String }],
  status: { type: String, enum: ['Open', 'Resolved'], default: 'Open' },
  createdAt: { type: Date, default: Date.now },
  resolvedAt: { type: Date, default: null }
}, { timestamps: true });

const messageSchema = new Schema({
  grantId: { type: Schema.Types.ObjectId, ref: 'Grant', index: true },
  purpose: { type: String, required: true },
  office: { type: String, required: true },
  recipient: { type: String, default: '' },
  subject: { type: String, required: true },
  body: { type: String, required: true },
  status: { type: String, enum: ['Proposed', 'Approved', 'Rejected', 'Sent'], default: 'Proposed' },
  approvedBy: { type: String, default: '' },
  approvedAt: { type: Date, default: null },
  sentAt: { type: Date, default: null }
}, { timestamps: true });

const sectionSchema = new Schema({
  sectionId: { type: String, required: true },
  title: { type: String, required: true },
  text: { type: String, required: true },
  status: { type: String, enum: ['Ready', 'Needs review'], default: 'Ready' },
  wordLimit: { type: Number, default: 250 },
  numbersUsed: [{ type: Number }],
  sourceReferences: [{ type: String }],
  evidence: [{
    indicatorCode: String,
    indicatorName: String,
    actual: Number,
    target: Number,
    unit: String,
    formula: String,
    sourceSubmissionIds: [String]
  }],
  history: [{ text: String, editedAt: Date, editedBy: String }]
}, { _id: false });

const reportSchema = new Schema({
  grantId: { type: Schema.Types.ObjectId, ref: 'Grant', required: true, index: true },
  title: { type: String, required: true },
  period: { type: String, required: true },
  status: { type: String, enum: ['Draft', 'In review', 'Approved', 'Sent'], default: 'Draft' },
  sections: [sectionSchema],
  grounding: {
    passed: { type: Boolean, default: false },
    unverified: [{ type: String }]
  },
  compliance: [{
    label: String,
    passed: Boolean,
    detail: String
  }],
  generatedWith: { type: String, default: 'deterministic' },
  approvedAt: { type: Date, default: null },
  sentAt: { type: Date, default: null }
}, { timestamps: true });

const auditLogSchema = new Schema({
  actor: { type: String, enum: ['User', 'Agent', 'System'], required: true },
  action: { type: String, required: true },
  entityType: { type: String, default: '' },
  entityId: { type: String, default: '' },
  details: { type: Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now, index: true }
});

module.exports = {
  Grant: mongoose.model('Grant', grantSchema),
  Indicator: mongoose.model('Indicator', indicatorSchema),
  Office: mongoose.model('Office', officeSchema),
  Submission: mongoose.model('Submission', submissionSchema),
  Issue: mongoose.model('Issue', issueSchema),
  Message: mongoose.model('Message', messageSchema),
  Report: mongoose.model('Report', reportSchema),
  AuditLog: mongoose.model('AuditLog', auditLogSchema)
};
