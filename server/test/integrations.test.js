const test = require('node:test');
const assert = require('node:assert/strict');
const { createDemoIntegrationPreview, getIntegrationStatuses, testKoboConnection } = require('../src/integrations');
const { isDemoAccessRequired, matchesDemoPassphrase } = require('../src/auth');

test('demo passphrase comparison is exact and timing-safe', () => {
  assert.equal(isDemoAccessRequired({ DEMO_ACCESS_PASSWORD: 'local-demo' }), true);
  assert.equal(isDemoAccessRequired({}), false);
  assert.equal(matchesDemoPassphrase('local-demo', 'local-demo'), true);
  assert.equal(matchesDemoPassphrase('wrong', 'local-demo'), false);
  assert.equal(matchesDemoPassphrase('', ''), false);
});

test('mock integration status is clearly marked simulated', () => {
  const statuses = getIntegrationStatuses({ mode: 'mock', geminiConfigured: false });
  assert.equal(statuses.length, 5);
  assert.ok(statuses.filter((provider) => provider.id !== 'gemini').every((provider) => provider.status === 'Mock mode' && provider.simulated));
  assert.equal(statuses.find((provider) => provider.id === 'gemini').status, 'Deterministic fallback');
});

test('configured Kobo API token is available for a real connection test', () => {
  const statuses = getIntegrationStatuses({
    mode: 'mock',
    geminiConfigured: false,
    koboConfigured: true
  });
  const kobo = statuses.find((provider) => provider.id === 'kobo');
  assert.equal(kobo.status, 'API token configured');
  assert.equal(kobo.simulated, false);
  assert.equal(statuses.find((provider) => provider.id === 'google-sheets').simulated, true);
});

test('Kobo connection test sends a read-only authenticated request', async () => {
  let request;
  const result = await testKoboConnection({
    token: 'rotated-test-token',
    baseUrl: 'https://eu.kobotoolbox.org',
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return { ok: true, status: 200 };
    }
  });

  assert.equal(request.url, 'https://eu.kobotoolbox.org/api/v2/assets/?limit=1');
  assert.equal(request.options.method, 'GET');
  assert.equal(request.options.headers.Authorization, 'Token rotated-test-token');
  assert.equal(result.simulated, false);
  assert.match(result.summary, /no submissions were retrieved/i);
});

test('Kobo connection test reports missing and rejected credentials safely', async () => {
  await assert.rejects(testKoboConnection({ token: '' }), {
    message: 'KOBO_API_TOKEN is not configured.',
    status: 503
  });

  await assert.rejects(testKoboConnection({
    token: 'secret-test-token',
    fetchImpl: async () => ({ ok: false, status: 401 })
  }), (error) => {
    assert.equal(error.status, 502);
    assert.match(error.message, /rejected the API token/i);
    assert.doesNotMatch(error.message, /secret-test-token/);
    return true;
  });
});

test('provider previews explicitly report that external services were not contacted', () => {
  const kobo = createDemoIntegrationPreview('kobo');
  const sheets = createDemoIntegrationPreview('google-sheets', { indicators: [{ code: 'A' }, { code: 'B' }] });
  const calendar = createDemoIntegrationPreview('google-calendar', { grants: [{}, {}] });
  const gmail = createDemoIntegrationPreview('gmail');
  const gemini = createDemoIntegrationPreview('gemini');

  assert.equal(kobo.forms[0].id, 'demo-wash-form');
  assert.equal(sheets.indicatorRows, 2);
  assert.equal(calendar.deadlineCount, 2);
  for (const result of [kobo, sheets, calendar, gmail, gemini]) {
    assert.equal(result.simulated, true);
  }
  assert.match(gmail.summary, /No email was sent/);
  assert.match(gemini.summary, /No Gemini request was made/);
  assert.match(sheets.summary, /no Google Sheet was read or written/);
});

test('unknown integration names are rejected', () => {
  assert.throws(() => createDemoIntegrationPreview('unknown-provider'), /Unsupported integration/);
});
