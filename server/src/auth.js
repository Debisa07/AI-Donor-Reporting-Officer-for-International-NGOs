const { timingSafeEqual } = require('node:crypto');

function isDemoAccessRequired(env = process.env) {
  return Boolean(env.DEMO_ACCESS_PASSWORD);
}

function matchesDemoPassphrase(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);
}

function requireDemoAccess(req, res, next) {
  if (
    req.path === '/health' ||
    req.path === '/auth/status' ||
    req.path === '/auth/login' ||
    req.path === '/webhooks/kobo' ||
    req.path === '/internal/tick'
  ) return next();

  const expected = process.env.DEMO_ACCESS_PASSWORD;
  if (!expected) return next();
  const provided = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!matchesDemoPassphrase(provided, expected)) {
    return res.status(401).json({ error: 'Enter the demo access password to use this workspace.' });
  }
  return next();
}

module.exports = { isDemoAccessRequired, matchesDemoPassphrase, requireDemoAccess };
