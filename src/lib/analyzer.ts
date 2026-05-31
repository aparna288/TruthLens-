import { deriveSourceReliability } from './sourceReliability';
import type { TruthLensResult } from '../types';

const suspiciousTerms = [
  'shocking',
  'secret',
  'you won\'t believe',
  'miracle',
  'exposed',
  'reveal',
  'urgent',
  'breaking',
  'exclusive',
  'click here',
  'guaranteed',
  'cure',
  'everyone knows',
  'never',
  'always'
];

const trustedTerms = ['according to', 'reported', 'confirmed', 'official', 'statement', 'data', 'research'];

function normalizeText(text: string) {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function scoreText(content: string): { score: number; reasons: string[] } {
  const normalized = normalizeText(content);
  const reasons: string[] = [];
  let score = 0.7;

  suspiciousTerms.forEach((term) => {
    if (normalized.includes(term)) {
      score -= 0.08;
      reasons.push(`Detected sensational or clickbait wording: "${term}".`);
    }
  });

  trustedTerms.forEach((term) => {
    if (normalized.includes(term)) {
      score += 0.05;
      reasons.push(`Found grounded language or evidence terms: "${term}".`);
    }
  });

  const capsCount = (content.match(/[A-Z]{3,}/g) || []).length;
  if (capsCount >= 2) {
    score -= 0.06;
    reasons.push('Multiple all-caps phrases suggest promotional or sensational framing.');
  }

  const punctuationFlags = (content.match(/[!?]/g) || []).length;
  if (punctuationFlags >= 3) {
    score -= 0.05;
    reasons.push('Excessive punctuation may indicate exaggerated claims.');
  }

  const hasQuote = /"/.test(content);
  if (hasQuote) {
    score += 0.04;
    reasons.push('Quoted statements can indicate direct sourcing or attribution.');
  }

  const numericEvidence = /(\d+%|\b\d{2,}\b|\b\d+\s+(million|billion|thousand)\b)/i.test(content);
  if (numericEvidence) {
    score += 0.04;
    reasons.push('Evidence-like numeric details add plausibility.');
  }

  score = Math.min(0.98, Math.max(0.08, score));
  return { score, reasons };
}

export function analyzeTruthLens(content: string, source: string): TruthLensResult {
  const { score: sourceReliability, hint: sourceHint } = deriveSourceReliability(source);
  const { score: textScore, reasons: textReasons } = scoreText(content);

  const credibilityScore = Math.round((textScore * 0.6 + sourceReliability * 0.4) * 100);

  let label: TruthLensResult['label'] = 'Suspicious';
  if (credibilityScore >= 75) {
    label = 'Real';
  } else if (credibilityScore <= 40) {
    label = 'Fake';
  }

  const reasoning = [
    `Content signal: ${(textScore * 100).toFixed(0)}%.`,
    `Source reliability: ${(sourceReliability * 100).toFixed(0)}%.`,
    ...textReasons.slice(0, 4)
  ];

  if (label === 'Real') {
    reasoning.push('Overall analysis indicates strong evidence language and a trustworthy source signal.');
  } else if (label === 'Fake') {
    reasoning.push('The content has strong sensational indicators and a low credibility signal, which frequently aligns with false or misleading news.');
  } else {
    reasoning.push('The story shows mixed signals, so further verification is recommended before trusting the claim.');
  }

  return {
    label,
    credibilityScore,
    sourceReliability: Math.round(sourceReliability * 100),
    reasoning,
    summary: `TruthLens classifies this story as ${label.toLowerCase()} with a credibility score of ${credibilityScore}.`,
    sourceHint
  };
}
