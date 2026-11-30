const providers = new Set(['kobo', 'google-sheets', 'gmail', 'google-calendar', 'gemini']);

function getIntegrationStatuses({ mode, geminiConfigured, koboConfigured = false }) {
  const providerMode = mode === 'mock' ? 'Mock mode' : 'Not connected';
  return [
    {
      id: 'kobo',
      name: 'KoboToolbox',
      status: koboConfigured ? 'API token configured' : providerMode,
      simulated: !koboConfigured && mode === 'mock'
    },
    { id: 'google-sheets', name: 'Google Sheets', status: providerMode, simulated: mode === 'mock' },
    { id: 'gmail', name: 'Gmail', status: providerMode, simulated: mode === 'mock' },
    { id: 'google-calendar', name: 'Google Calendar', status: providerMode, simulated: mode === 'mock' },
    { id: 'gemini', name: 'Gemini', status: geminiConfigured ? 'API key configured' : 'Deterministic fallback', simulated: mode === 'mock' }
  ];
}

async function testKoboConnection({
  token,
  baseUrl = 'https://kf.kobotoolbox.org',
  fetchImpl = fetch,
  timeoutMs = 10000
}) {
  if (!token?.trim()) {
    throw Object.assign(new Error('KOBO_API_TOKEN is not configured.'), { status: 503 });
  }

  let endpoint;
  try {
    const base = new URL(baseUrl);
    if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') {
      throw Object.assign(new Error('KOBO_API_URL must use HTTPS.'), { status: 500 });
    }
    endpoint = new URL('/api/v2/assets/?limit=1', base);
  } catch (error) {
    if (error instanceof TypeError) {
      throw Object.assign(new Error('KOBO_API_URL must be a valid HTTPS URL.'), { status: 500 });
    }
    throw error;
  }

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Token ${token.trim()}`
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      throw Object.assign(new Error('KoboToolbox did not respond before the connection test timed out.'), { status: 504 });
    }
    throw Object.assign(new Error('Could not reach the KoboToolbox API. Check the API URL and server network access.'), { status: 502 });
  }

  if (response.status === 401 || response.status === 403) {
    throw Object.assign(new Error('KoboToolbox rejected the API token. Check that the token is valid for this server.'), { status: 502 });
  }
  if (!response.ok) {
    throw Object.assign(new Error(`KoboToolbox connection test failed with HTTP ${response.status}.`), { status: 502 });
  }

  return {
    provider: 'kobo',
    simulated: false,
    summary: 'KoboToolbox connection succeeded. Authentication was verified; no submissions were retrieved.'
  };
}

function createDemoIntegrationPreview(provider, { grants = [], indicators = [] } = {}) {
  if (!providers.has(provider)) {
    throw new Error(`Unsupported integration: ${provider}.`);
  }

  switch (provider) {
    case 'kobo':
      return {
        provider,
        simulated: true,
        summary: 'Mock connection successful. No Kobo API request or submission sync was performed.',
        forms: [{ id: 'demo-wash-form', name: 'Synthetic WASH monitoring form' }]
      };
    case 'google-sheets':
      return {
        provider,
        simulated: true,
        summary: `Mock connection successful. ${indicators.length} indicator rows are available for a sheet sync preview; no Google Sheet was read or written.`,
        indicatorRows: indicators.length
      };
    case 'gmail':
      return {
        provider,
        simulated: true,
        summary: 'Mock connection successful. No email was sent.'
      };
    case 'google-calendar':
      return {
        provider,
        simulated: true,
        summary: `Mock connection successful. ${grants.length} grant deadlines are available for a calendar preview; no calendar event was created.`,
        deadlineCount: grants.length
      };
    case 'gemini':
      return {
        provider,
        simulated: true,
        summary: 'No Gemini request was made by this connection test. Report drafting uses Gemini only when GEMINI_API_KEY is configured.'
      };
    default:
      throw new Error(`Unsupported integration: ${provider}.`);
  }
}

module.exports = { createDemoIntegrationPreview, getIntegrationStatuses, testKoboConnection };
