const sourceScores: Record<string, number> = {
  'nytimes.com': 0.92,
  'bbc.com': 0.91,
  'bbc.co.uk': 0.91,
  'cnn.com': 0.88,
  'reuters.com': 0.94,
  'apnews.com': 0.90,
  'washingtonpost.com': 0.89,
  'theguardian.com': 0.90,
  'npr.org': 0.88,
  'aljazeera.com': 0.82,
  'wsj.com': 0.90,
  'economist.com': 0.89,
  'breitbart.com': 0.20,
  'infowars.com': 0.12,
  'theonion.com': 0.15,
  'babylonbee.com': 0.15,
  'dailymail.co.uk': 0.45,
  'zerohedge.com': 0.35,
  'naturalnews.com': 0.18,
  'newsmax.com': 0.42,
  'oann.com': 0.30,
};

const satireDomains = new Set(['theonion.com', 'babylonbee.com', 'clickhole.com']);

export function extractDomain(source: string): string {
  const normalized = source.trim().toLowerCase();
  let domain = normalized.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];

  if (!domain) return '';

  for (const known of Object.keys(sourceScores)) {
    if (domain === known || domain.endsWith(`.${known}`)) {
      return known;
    }
  }

  return domain;
}

export function deriveSourceReliability(source: string): { score: number; hint: string } {
  const domain = extractDomain(source);

  if (!domain) {
    return {
      score: 0.50,
      hint: 'No source URL detected. Credibility cannot be assessed without a publisher domain.',
    };
  }

  if (satireDomains.has(domain)) {
    return {
      score: 0.15,
      hint: `${domain} is a known satire outlet. Content should be treated as fictional.`,
    };
  }

  const knownScore = sourceScores[domain];
  if (typeof knownScore === 'number') {
    return {
      score: knownScore,
      hint: `Recognized publisher ${domain}. Source reliability reflects editorial track record.`,
    };
  }

  if (domain.endsWith('.gov') || domain.endsWith('.edu')) {
    return {
      score: 0.85,
      hint: `${domain} is an institutional (.gov/.edu) domain with higher baseline trust.`,
    };
  }

  return {
    score: 0.52,
    hint: `${domain} is not in the TruthLens publisher list. A neutral baseline score was applied.`,
  };
}

export function deriveLabel(credibilityScore: number, sourceReliability: number): 'Real' | 'Fake' | 'Suspicious' {
  if (sourceReliability <= 0.22 && credibilityScore <= 55) return 'Fake';
  if (sourceReliability <= 0.30) return credibilityScore <= 48 ? 'Fake' : 'Suspicious';
  if (sourceReliability >= 0.90 && credibilityScore >= 60) return 'Real';
  if (sourceReliability >= 0.82 && credibilityScore >= 68) return 'Real';
  if (credibilityScore >= 80) return 'Real';
  if (credibilityScore <= 35) return 'Fake';
  return 'Suspicious';
}
