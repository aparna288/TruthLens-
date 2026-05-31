import { deriveLabel, deriveSourceReliability, extractDomain } from './sourceReliability';
import type { TruthLensResult } from '../types';

const suspiciousPhrases = [
  "you won't believe",
  'click here',
  'miracle cure',
  'doctors hate',
  "they don't want you to know",
  'one weird trick',
  'shocking truth',
  'secret cure',
  'guaranteed cure',
];

const suspiciousWords = ['shocking', 'miracle', 'exposed', 'hoax', 'scam', 'conspiracy', 'clickbait'];

const trustedPhrases = [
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

const satireDomains = new Set(['theonion.com', 'babylonbee.com', 'clickhole.com']);

function normalizeText(text: string) {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function includesWord(text: string, word: string) {
  const pattern = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return pattern.test(text);
}

function scoreText(content: string): { score: number; reasons: string[] } {
  const normalized = normalizeText(content);
  const reasons: string[] = [];
  let score = 0.72;

  suspiciousPhrases.forEach((phrase) => {
    if (normalized.includes(phrase)) {
      score -= 0.12;
      reasons.push(`Sensational phrase detected: "${phrase}".`);
    }
  });

  suspiciousWords.forEach((word) => {
    if (includesWord(normalized, word)) {
      score -= 0.07;
      reasons.push(`High-risk wording detected: "${word}".`);
    }
  });

  trustedPhrases.forEach((phrase) => {
    if (normalized.includes(phrase)) {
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

  const numericEvidence = /(\d+%|\b\d{2,}\b|\b\d+\s+(million|billion|thousand)\b)/i.test(content);
  if (numericEvidence) {
    score += 0.04;
    reasons.push('Specific numeric details were found in the text.');
  }

  score = Math.min(0.97, Math.max(0.10, score));
  return { score, reasons };
}

export function analyzeTruthLens(content: string, source: string): TruthLensResult {
  const domain = extractDomain(source);
  const { score: sourceReliability, hint: sourceHint } = deriveSourceReliability(source);
  const { score: textScore, reasons: textReasons } = scoreText(content);

  const credibilityScore = Math.round((textScore * 0.55 + sourceReliability * 0.45) * 100);
  let label = deriveLabel(credibilityScore, sourceReliability);

  if (satireDomains.has(domain)) {
    label = 'Fake';
  }

  const reasoning = [
    'Analysis mode: local heuristic (no live fact-checking).',
    `Content signal: ${Math.round(textScore * 100)}%.`,
    `Source reliability (${domain || 'unknown'}): ${Math.round(sourceReliability * 100)}%.`,
    ...textReasons.slice(0, 4),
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
    summary:
      label === 'Suspicious'
        ? `Heuristic scan: mixed signals (score ${credibilityScore}%). Pattern-based only — not a verified fact-check.`
        : `Heuristic scan: classified as ${label.toLowerCase()} (score ${credibilityScore}%). Pattern-based only — not a verified fact-check.`,
    sourceHint,
  };
}
