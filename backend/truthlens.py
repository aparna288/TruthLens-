from dataclasses import dataclass
from typing import List
import re

SUSPICIOUS_TERMS = [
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
]

TRUSTED_TERMS = [
    'according to',
    'reported',
    'confirmed',
    'official',
    'statement',
    'data',
    'research'
]

KNOWN_SOURCE_SCORES = {
    'nytimes.com': 0.92,
    'bbc.com': 0.91,
    'cnn.com': 0.88,
    'reuters.com': 0.94,
    'apnews.com': 0.90,
    'washingtonpost.com': 0.89,
    'theguardian.com': 0.90,
    'npr.org': 0.88,
    'aljazeera.com': 0.82,
    'breitbart.com': 0.20,
    'infowars.com': 0.12,
    'theonion.com': 0.28,
    'dailymail.co.uk': 0.45,
    'zerohedge.com': 0.35
}


@dataclass
class TruthLensResult:
    label: str
    credibility_score: int
    source_reliability: int
    reasoning: List[str]
    summary: str
    source_hint: str


def normalize_text(text: str) -> str:
    return re.sub(r'\s+', ' ', text.lower()).strip()


def derive_source_reliability(source: str) -> tuple[float, str]:
    normalized = source.strip().lower()
    domain = re.sub(r'^https?://', '', normalized)
    domain = re.sub(r'^www\.', '', domain)
    domain = re.split(r'[/?#]', domain)[0] if domain else ''

    if not domain:
        return 0.55, 'No source domain provided. Defaulting to a cautious reliability estimate.'

    known_score = KNOWN_SOURCE_SCORES.get(domain)
    if known_score is not None:
        return known_score, (
            f'Recognized source domain {domain}. Reliability is estimated from editorial history and trust metrics.'
        )

    brand_signal = 0.82 if domain.endswith('.edu') or domain.endswith('.gov') else 0.55
    return brand_signal, (
        f'Unknown or independent source domain {domain}. The system assigns a conservative reliability estimate.'
    )


def score_text(content: str) -> tuple[float, list[str]]:
    normalized = normalize_text(content)
    reasons: list[str] = []
    score = 0.7

    for term in SUSPICIOUS_TERMS:
        if term in normalized:
            score -= 0.08
            reasons.append(f'Detected clickbait or sensational wording: "{term}".')

    for term in TRUSTED_TERMS:
        if term in normalized:
            score += 0.05
            reasons.append(f'Found evidence-oriented language: "{term}".')

    caps_count = len(re.findall(r'[A-Z]{3,}', content))
    if caps_count >= 2:
        score -= 0.06
        reasons.append('Multiple uppercase phrases suggest sensational framing.')

    punctuation_flags = len(re.findall(r'[!?]', content))
    if punctuation_flags >= 3:
        score -= 0.05
        reasons.append('Excessive punctuation may indicate exaggerated claims.')

    if '"' in content:
        score += 0.04
        reasons.append('Quoted statements can imply direct attribution or source references.')

    numeric_evidence = re.search(r'(\d+%|\b\d{2,}\b|\b\d+\s+(million|billion|thousand)\b)', content, re.IGNORECASE)
    if numeric_evidence:
        score += 0.04
        reasons.append('Numeric evidence improves plausibility of the report.')

    score = min(0.98, max(0.08, score))
    return score, reasons


def analyze_truthlens(content: str, source: str) -> TruthLensResult:
    source_reliability, source_hint = derive_source_reliability(source)
    text_score, text_reasons = score_text(content)
    credibility_score = round((text_score * 0.6 + source_reliability * 0.4) * 100)

    if credibility_score >= 75:
        label = 'Real'
    elif credibility_score <= 40:
        label = 'Fake'
    else:
        label = 'Suspicious'

    reasoning = [
        f'Content signal: {round(text_score * 100)}%.',
        f'Source reliability: {round(source_reliability * 100)}%.',
        *text_reasons[:4]
    ]

    if label == 'Real':
        reasoning.append('The story uses grounded language and matches a strong source signal.')
    elif label == 'Fake':
        reasoning.append('The content has multiple sensational or unreliable indicators.')
    else:
        reasoning.append('Mixed signals mean additional verification is recommended.')

    summary = f'TruthLens classifies this story as {label.lower()} with a credibility score of {credibility_score}%.'

    return TruthLensResult(
        label=label,
        credibility_score=credibility_score,
        source_reliability=round(source_reliability * 100),
        reasoning=reasoning,
        summary=summary,
        source_hint=source_hint
    )
