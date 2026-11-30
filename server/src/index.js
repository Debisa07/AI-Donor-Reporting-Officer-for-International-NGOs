require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const routes = require('./routes');

const app = express();
const port = Number(process.env.PORT || 4000);

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
  methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Kobo-Secret']
}));
app.use(express.json({ limit: '6mb' }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api', routes);

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'CSV files must be 5 MB or smaller.' });
  if (error.name === 'ValidationError') return res.status(400).json({ error: error.message });
  if (error.name === 'CastError') return res.status(400).json({ error: 'The supplied record ID is invalid.' });
  res.status(error.status || 500).json({ error: error.status ? error.message : 'The API could not complete this request.' });
});

async function start() {
  if (process.env.NODE_ENV === 'production' && !process.env.DEMO_ACCESS_PASSWORD) {
    throw new Error('DEMO_ACCESS_PASSWORD must be configured before production startup.');
  }
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/reportpilot';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  app.listen(port, () => console.log(`ReportPilot API listening on http://localhost:${port}`));
}

if (require.main === module) {
  start().catch((error) => {
    console.error('ReportPilot API failed to start:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { app, start };
