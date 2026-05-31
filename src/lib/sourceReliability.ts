const sourceScores: Record<string, number> = {
  'nytimes.com': 0.92,
  'bbc.com': 0.91,
  'cnn.com': 0.88,
  'reuters.com': 0.94,
  'apnews.com': 0.90,
  'washingtonpost.com': 0.89,
  'theguardian.com': 0.90,
  'bbc.co.uk': 0.91,
  'npr.org': 0.88,
  'aljazeera.com': 0.82,
  'breitbart.com': 0.20,
  'infowars.com': 0.12,
  'theonion.com': 0.28,
  'dailymail.co.uk': 0.45,
  'zerohedge.com': 0.35
};

export function deriveSourceReliability(source: string): { score: number; hint: string } {
  const normalized = source.trim().toLowerCase();
  const domain = normalized.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];

  if (!domain) {
    return {
      score: 0.55,
      hint: 'No source domain provided. Defaulting to moderate trust until a clear publisher is identified.'
    };
  }

  const knownScore = sourceScores[domain];
  if (typeof knownScore === 'number') {
    return {
      score: knownScore,
      hint: `Recognized source domain: ${domain}. Reliability score is based on editorial history and trust metrics.`
    };
  }

  const brandSignal = domain.endsWith('.edu') || domain.endsWith('.gov') ? 0.82 : 0.55;
  return {
    score: brandSignal,
    hint: `Unknown or independent domain: ${domain}. The system assigns a cautious reliability estimate.`
  };
}
