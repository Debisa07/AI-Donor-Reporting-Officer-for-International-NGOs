async function draftWithGemini({ grant, indicators, approvedContext = '' }) {
  if (!process.env.GEMINI_API_KEY) return null;

  const prompt = {
    role: 'You draft donor-report narrative for an NGO reporting officer.',
    rules: [
      'Use only the verified aggregates and approved context in the input.',
      'Never invent or alter a number, date, place, person, beneficiary detail, or result.',
      'Do not infer causation or claim impact that the supplied data does not establish.',
      'Include one section with sectionId "verified-results" that presents the supplied indicator results.',
      'Return JSON with a sections array. Each item must have sectionId, title, text, and numbersUsed.'
    ],
    grant: {
      funder: grant.funder,
      reportPeriod: grant.period,
      profile: grant.profile
    },
    verifiedIndicators: indicators.map((item) => ({
      code: item.code,
      name: item.name,
      unit: item.unit,
      actual: item.actual,
      target: item.target,
      percentageAchieved: item.percentageAchieved,
      validatedSubmissionCount: item.validatedSubmissionCount
    })),
    approvedContext
  };

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(prompt) }] }],
        generationConfig: { responseMimeType: 'application/json' }
      }),
      signal: AbortSignal.timeout(30000)
    }
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Gemini request failed (${response.status}): ${body.slice(0, 400)}`);
  }
  const payload = await response.json();
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
  if (!text) throw new Error('Gemini returned no narrative content.');
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed.sections)) throw new Error('Gemini response did not contain a sections array.');
  return parsed.sections;
}

module.exports = { draftWithGemini };
