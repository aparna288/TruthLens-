/**
 * TruthLens — Shared analysis logic for the browser extension.
 * Uses the RAG backend when available; otherwise runs a transparent local heuristic.
 */

const SUSPICIOUS_PHRASES = [
  "you won't believe",
  'click here',
  'miracle cure',
  'doctors hate',
  'they dont want you to know',
  "they don't want you to know",
  'one weird trick',
  'shocking truth',
  'secret cure',
  'guaranteed cure',
  'big pharma',
  'deep state cover',
  'mainstream media wont tell',
  "mainstream media won't tell",
];

const SUSPICIOUS_WORDS = [
  'shocking',
  'miracle',
  'exposed',
  'hoax',
  'scam',
  'conspiracy',
  'clickbait',
];

const TRUSTED_PHRASES = [
  'according to',
  'reported by',
  'confirmed by',
  'official statement',
  'peer-reviewed',
  'published in',
  'researchers found',
  'study found',
  'data shows',
];

const KNOWN_SOURCE_SCORES = {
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

const SATIRE_DOMAINS = new Set(['theonion.com', 'babylonbee.com', 'clickhole.com']);

const BACKEND_URL = 'http://127.0.0.1:9000/api/analyze';
const BACKEND_TIMEOUT_MS = 15000;

function normalizeText(text) {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function extractDomain(source) {
  const normalized = source.trim().toLowerCase();
  let domain = normalized.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];

  if (!domain) return '';

  for (const known of Object.keys(KNOWN_SOURCE_SCORES)) {
    if (domain === known || domain.endsWith(`.${known}`)) {
      return known;
    }
  }

  return domain;
}

function deriveSourceReliability(source) {
  const domain = extractDomain(source);

  if (!domain) {
    return {
      score: 0.50,
      hint: 'No source URL detected. Credibility cannot be assessed without a publisher domain.',
    };
  }

  if (SATIRE_DOMAINS.has(domain)) {
    return {
      score: 0.15,
      hint: `${domain} is a known satire outlet. Content should be treated as fictional even if it reads like news.`,
    };
  }

  const knownScore = KNOWN_SOURCE_SCORES[domain];
  if (typeof knownScore === 'number') {
    return {
      score: knownScore,
      hint: `Recognized publisher ${domain}. Source reliability reflects editorial track record and trust metrics.`,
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
    hint: `${domain} is not in the TruthLens publisher list. A neutral baseline score was applied — verify independently.`,
  };
}

function includesPhrase(text, phrase) {
  return text.includes(phrase);
}

function includesWord(text, word) {
  const pattern = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return pattern.test(text);
}

function scoreText(content) {
  const normalized = normalizeText(content);
  const reasons = [];
  let score = 0.72;

  SUSPICIOUS_PHRASES.forEach((phrase) => {
    if (includesPhrase(normalized, phrase)) {
      score -= 0.12;
      reasons.push(`Sensational phrase detected: "${phrase}".`);
    }
  });

  SUSPICIOUS_WORDS.forEach((word) => {
    if (includesWord(normalized, word)) {
      score -= 0.07;
      reasons.push(`High-risk wording detected: "${word}".`);
    }
  });

  TRUSTED_PHRASES.forEach((phrase) => {
    if (includesPhrase(normalized, phrase)) {
      score += 0.06;
      reasons.push(`Evidence-oriented phrasing found: "${phrase}".`);
    }
  });

  const capsCount = (content.match(/\b[A-Z]{4,}\b/g) || []).length;
  if (capsCount >= 3) {
    score -= 0.08;
    reasons.push('Repeated ALL-CAPS emphasis suggests sensational framing.');
  }

  const exclamationCount = (content.match(/!/g) || []).length;
  if (exclamationCount >= 4) {
    score -= 0.06;
    reasons.push('Heavy exclamation use may indicate exaggerated claims.');
  }

  if (/"/.test(content) || /said|stated|told reporters/i.test(content)) {
    score += 0.05;
    reasons.push('Direct attribution or quoted speech improves traceability.');
  }

  if (/(\d+%|\b\d{2,}\b|\b\d+\s+(million|billion|thousand)\b)/i.test(content)) {
    score += 0.04;
    reasons.push('Specific numeric details were found in the text.');
  }

  score = Math.min(0.97, Math.max(0.10, score));
  return { score, reasons };
}

function deriveLabel(credibilityScore, sourceReliability) {
  const src = sourceReliability;

  if (src <= 0.22 && credibilityScore <= 55) return 'Fake';
  if (src <= 0.30) return credibilityScore <= 48 ? 'Fake' : 'Suspicious';
  if (src >= 0.90 && credibilityScore >= 60) return 'Real';
  if (src >= 0.82 && credibilityScore >= 68) return 'Real';
  if (credibilityScore >= 80) return 'Real';
  if (credibilityScore <= 35) return 'Fake';
  return 'Suspicious';
}

function analyzeTruthLens(content, source) {
  const domain = extractDomain(source);
  const { score: sourceReliability, hint } = deriveSourceReliability(source);
  const { score: textScore, reasons } = scoreText(content);

  const credibilityScore = Math.round((textScore * 0.55 + sourceReliability * 0.45) * 100);
  let label = deriveLabel(credibilityScore, sourceReliability);

  if (SATIRE_DOMAINS.has(domain)) {
    label = 'Fake';
  }

  const summary =
    label === 'Suspicious'
      ? `Heuristic scan: mixed signals for this story (score ${credibilityScore}%). This is pattern-based only — not a verified fact-check.`
      : `Heuristic scan: classified as ${label.toLowerCase()} (score ${credibilityScore}%). Pattern-based only — not a verified fact-check.`;

  const reasoning = [
    `Analysis mode: local heuristic (no live fact-checking).`,
    `Content signal: ${Math.round(textScore * 100)}%.`,
    `Source reliability (${domain || 'unknown'}): ${Math.round(sourceReliability * 100)}%.`,
    ...reasons.slice(0, 4),
  ];

  if (label === 'Real') {
    reasoning.push('Strong publisher signal and grounded language — but still verify with primary sources.');
  } else if (label === 'Fake') {
    reasoning.push('Low-trust publisher and/or multiple sensational indicators detected.');
  } else {
    reasoning.push('Signals are mixed or the publisher is unknown. Manual verification is recommended.');
  }

  return {
    label,
    credibilityScore,
    sourceReliability: Math.round(sourceReliability * 100),
    reasoning,
    summary,
    sourceHint: hint,
    isRAG: false,
    analysisMode: 'heuristic',
  };
}

async function asyncAnalyzeTruthLens(content, source) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), BACKEND_TIMEOUT_MS);

    const response = await fetch(BACKEND_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, source }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      const isHeuristic = data.reasoning.some(
        (line) => line.includes('Local Heuristic') || line.includes('Heuristic Mode') || line.includes('Heuristic Fallback')
      );

      return {
        label: data.label,
        credibilityScore: data.credibility_score,
        sourceReliability: data.source_reliability,
        reasoning: data.reasoning,
        summary: data.summary,
        sourceHint: data.source_hint,
        isRAG: !isHeuristic,
        analysisMode: isHeuristic ? 'heuristic-fallback' : 'rag',
      };
    }
  } catch (err) {
    console.warn('TruthLens: backend unreachable, using local heuristic.', err);
  }

  const localResult = analyzeTruthLens(content, source);
  localResult.reasoning.push(
    '⚠️ Backend offline: start the TruthLens server (python backend/app.py) for Google Search RAG fact-checking. This result uses text patterns only and does not search the web.'
  );
  return localResult;
}
