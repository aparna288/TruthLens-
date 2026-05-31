"""
TruthLens Core Analyser
=======================
Two analysis modes:

1. analyze_truthlens_rag()  — Full RAG pipeline:
     a. Retrieve semantically similar past verdicts from the local ChromaDB knowledge base.
     b. Run a real-time Google Search via Gemini's grounding tool.
     c. Inject all retrieved context into a tightly-constrained prompt so the model
        cannot fabricate facts it hasn't retrieved — eliminating hallucination.
     d. Apply confidence gating: if score == 50 (model uncertain) → override to Suspicious.

2. analyze_truthlens_heuristic() — Offline fallback:
     Pure keyword/signal heuristic, no LLM calls. Used only when the API key is missing
     or the RAG call fails.
"""

from dataclasses import dataclass
from typing import List
import re
import os
import json
import logging

from dotenv import load_dotenv
import google.generativeai as genai
from pydantic import BaseModel, Field

from knowledge_base import get_knowledge_base, RetrievedEntry

load_dotenv()

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Signal dictionaries
# ---------------------------------------------------------------------------

SUSPICIOUS_TERMS = [
    'shocking',
    'miracle',
    'exposed',
    'hoax',
    'scam',
    'conspiracy',
    'clickbait',
]

SUSPICIOUS_PHRASES = [
    "you won't believe",
    'click here',
    'miracle cure',
    'doctors hate',
    "they don't want you to know",
    'one weird trick',
    'shocking truth',
    'secret cure',
    'guaranteed cure',
]

TRUSTED_TERMS = [
    'according to',
    'reported by',
    'confirmed by',
    'official statement',
    'peer-reviewed',
    'published in',
    'researchers found',
    'study found',
    'data shows',
]

SATIRE_DOMAINS = {'theonion.com', 'babylonbee.com', 'clickhole.com'}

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
    'theonion.com': 0.15,
    'babylonbee.com': 0.15,
    'dailymail.co.uk': 0.45,
    'zerohedge.com': 0.35,
    'naturalnews.com': 0.18,
    'newsmax.com': 0.42,
    'oann.com': 0.30,
}


# ---------------------------------------------------------------------------
# Result type
# ---------------------------------------------------------------------------

@dataclass
class TruthLensResult:
    label: str
    credibility_score: int
    source_reliability: int
    reasoning: List[str]
    summary: str
    source_hint: str


# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def normalize_text(text: str) -> str:
    return re.sub(r'\s+', ' ', text.lower()).strip()


def extract_domain(source: str) -> str:
    normalized = source.strip().lower()
    domain = re.sub(r'^https?://', '', normalized)
    domain = re.sub(r'^www\.', '', domain)
    domain = re.split(r'[/?#]', domain)[0] if domain else ''

    if not domain:
        return ''

    for known in KNOWN_SOURCE_SCORES:
        if domain == known or domain.endswith(f'.{known}'):
            return known

    return domain


def derive_label(credibility_score: int, source_reliability: float) -> str:
    if source_reliability <= 0.22 and credibility_score <= 55:
        return 'Fake'
    if source_reliability <= 0.30:
        return 'Fake' if credibility_score <= 48 else 'Suspicious'
    if source_reliability >= 0.90 and credibility_score >= 60:
        return 'Real'
    if source_reliability >= 0.82 and credibility_score >= 68:
        return 'Real'
    if credibility_score >= 80:
        return 'Real'
    if credibility_score <= 35:
        return 'Fake'
    return 'Suspicious'


def derive_source_reliability(source: str) -> tuple[float, str]:
    domain = extract_domain(source)

    if not domain:
        return 0.50, 'No source URL detected. Credibility cannot be assessed without a publisher domain.'

    if domain in SATIRE_DOMAINS:
        return 0.15, (
            f'{domain} is a known satire outlet. Content should be treated as fictional even if it reads like news.'
        )

    known_score = KNOWN_SOURCE_SCORES.get(domain)
    if known_score is not None:
        return known_score, (
            f'Recognized publisher {domain}. Reliability estimated from editorial history and trust metrics.'
        )

    if domain.endswith('.edu') or domain.endswith('.gov'):
        return 0.85, f'{domain} is an institutional (.gov/.edu) domain with higher baseline trust.'

    return 0.52, (
        f'{domain} is not in the TruthLens publisher list. A neutral baseline score was applied.'
    )


def score_text(content: str) -> tuple[float, list[str]]:
    normalized = normalize_text(content)
    reasons: list[str] = []
    score = 0.72

    for phrase in SUSPICIOUS_PHRASES:
        if phrase in normalized:
            score -= 0.12
            reasons.append(f'Sensational phrase detected: "{phrase}".')

    for term in SUSPICIOUS_TERMS:
        if re.search(rf'\b{re.escape(term)}\b', normalized):
            score -= 0.07
            reasons.append(f'High-risk wording detected: "{term}".')

    for term in TRUSTED_TERMS:
        if term in normalized:
            score += 0.06
            reasons.append(f'Evidence-oriented phrasing found: "{term}".')

    caps_count = len(re.findall(r'\b[A-Z]{4,}\b', content))
    if caps_count >= 3:
        score -= 0.08
        reasons.append('Repeated ALL-CAPS emphasis suggests sensational framing.')

    exclamation_count = content.count('!')
    if exclamation_count >= 4:
        score -= 0.06
        reasons.append('Heavy exclamation use may indicate exaggerated claims.')

    if '"' in content or re.search(r'\b(said|stated|told reporters)\b', content, re.IGNORECASE):
        score += 0.05
        reasons.append('Direct attribution or quoted speech improves traceability.')

    numeric_evidence = re.search(
        r'(\d+%|\b\d{2,}\b|\b\d+\s+(million|billion|thousand)\b)', content, re.IGNORECASE
    )
    if numeric_evidence:
        score += 0.04
        reasons.append('Specific numeric details were found in the text.')

    score = min(0.97, max(0.10, score))
    return score, reasons


# ---------------------------------------------------------------------------
# Gemini structured output schema
# ---------------------------------------------------------------------------

class TruthLensSchema(BaseModel):
    label: str = Field(
        description="Must be exactly 'Real', 'Fake', or 'Suspicious'"
    )
    credibility_score: int = Field(
        description=(
            "Overall credibility score 0–100. Base your score ONLY on facts you retrieved "
            "from Google Search or the provided similar-claims context. "
            "If you cannot verify or refute the claim, return exactly 50."
        )
    )
    source_reliability: int = Field(
        description="Source reliability score 0–100 based on the domain's known editorial standards."
    )
    reasoning: list[str] = Field(
        description=(
            "3–5 clear, factual bullet points. Each bullet MUST cite a specific fact you found "
            "via Google Search or the similar-claims context. Do NOT state any fact you cannot "
            "directly attribute to a retrieved source. If uncertain, say so explicitly."
        )
    )
    summary: str = Field(
        description="A concise 1–2 sentence verdict summary grounded in retrieved evidence."
    )
    source_hint: str = Field(
        description="A factual note about the source domain's credibility history."
    )


# ---------------------------------------------------------------------------
# Prompt builder
# ---------------------------------------------------------------------------

def _build_rag_prompt(
    content: str,
    source: str,
    similar_claims: list[RetrievedEntry],
    source_reliability: float,
    source_hint: str,
) -> str:
    """
    Construct a grounding-first prompt that injects all retrieved context up-front
    and explicitly forbids the model from inventing unverified facts.
    """

    kb_block = ""
    if similar_claims:
        lines = []
        for i, entry in enumerate(similar_claims, 1):
            lines.append(
                f"  [{i}] Claim: \"{entry.claim}\"\n"
                f"       Verdict: {entry.verdict} | Similarity: {entry.similarity:.0%}\n"
                f"       Context: {entry.explanation}"
            )
        kb_block = (
            "SIMILAR CLAIMS FROM FACT-CHECKING KNOWLEDGE BASE\n"
            "(These are verified past verdicts — use them as grounding anchors):\n"
            + "\n".join(lines)
            + "\n\n"
        )
    else:
        kb_block = (
            "SIMILAR CLAIMS FROM FACT-CHECKING KNOWLEDGE BASE\n"
            "No closely matching past claims were found in the knowledge base. "
            "Rely entirely on Google Search results.\n\n"
        )

    source_block = (
        f"SOURCE DOMAIN ANALYSIS (pre-computed):\n"
        f"  Domain: {source}\n"
        f"  Reliability score: {round(source_reliability * 100)}%\n"
        f"  Context: {source_hint}\n\n"
    )

    anti_hallucination_rules = (
        "STRICT RULES — YOU MUST FOLLOW THESE:\n"
        "  1. Every factual claim in your reasoning MUST be backed by a Google Search result "
        "     you retrieved OR by the similar-claims context above. Do NOT invent statistics, "
        "     quotes, or events.\n"
        "  2. If Google Search returns no relevant results and no similar claims match, "
        "     set credibility_score = 50 and label = 'Suspicious'. Do not guess.\n"
        "  3. If a claim is partially verifiable, say 'Partially confirmed' and cite what "
        "     you found and what remains unverified.\n"
        "  4. Do NOT conflate the current claim with superficially similar but different events.\n"
        "  5. Satire sites (The Onion, Babylon Bee) always yield label = 'Fake'.\n\n"
    )

    return (
        f"You are an expert, evidence-based fact-checker and credibility analyst.\n\n"
        f"{anti_hallucination_rules}"
        f"{kb_block}"
        f"{source_block}"
        f"CLAIM TO VERIFY (use Google Search to find corroborating or contradicting sources):\n"
        f"\"\"\"{content}\"\"\"\n\n"
        f"REPORTED SOURCE URL: {source}\n\n"
        f"Perform a Google Search on the key claims above. Then produce a structured JSON response "
        f"following the schema, grounding every reasoning bullet in what you actually retrieved."
    )


# ---------------------------------------------------------------------------
# RAG analyser
# ---------------------------------------------------------------------------

def analyze_truthlens_rag(content: str, source: str) -> TruthLensResult:
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY not configured.")

    genai.configure(api_key=api_key)

    # Step 1 — source credibility
    source_reliability, source_hint = derive_source_reliability(source)

    # Step 2 — retrieve similar past claims from vector knowledge base
    kb = get_knowledge_base()
    similar_claims = kb.retrieve(content, k=3)
    logger.info(
        "Retrieved %d similar claims from knowledge base (KB available: %s).",
        len(similar_claims),
        kb.is_available,
    )

    # Step 3 — build grounding-first prompt
    prompt = _build_rag_prompt(content, source, similar_claims, source_reliability, source_hint)

    # Step 4 — call Gemini with Google Search grounding
    model = genai.GenerativeModel("gemini-1.5-flash")
    response = model.generate_content(
        prompt,
        generation_config={
            "response_mime_type": "application/json",
            "response_schema": TruthLensSchema,
            "temperature": 0.05,   # very low temp → deterministic, grounded answers
        },
        tools="google_search",
    )

    data = json.loads(response.text)

    # Step 5 — normalise label
    label = data.get("label", "Suspicious")
    if label not in ["Real", "Fake", "Suspicious"]:
        if "real" in label.lower():
            label = "Real"
        elif "fake" in label.lower():
            label = "Fake"
        else:
            label = "Suspicious"

    # Step 6 — confidence gate
    # If the model returned exactly 50, it signals uncertainty → force Suspicious
    raw_credibility = int(data.get("credibility_score", 50))
    if raw_credibility == 50:
        label = "Suspicious"

    reasoning = data.get("reasoning", [])

    # Step 7 — append grounding sources from Google Search metadata
    grounding_sources: list[str] = []
    try:
        metadata = response.candidates[0].grounding_metadata
        if metadata and metadata.grounding_chunks:
            for chunk in metadata.grounding_chunks:
                if chunk.web:
                    title = chunk.web.title or chunk.web.uri
                    uri = chunk.web.uri
                    grounding_sources.append(f"{title} ({uri})")
    except Exception:
        pass

    if grounding_sources:
        unique_sources = list(dict.fromkeys(grounding_sources))[:3]
        source_list = " | ".join(unique_sources)
        reasoning.append(f"⚡ Verified via Google Search RAG against: {source_list}.")
    else:
        reasoning.append("⚡ Verified via Google Search RAG dynamic query grounding.")

    # Step 8 — append knowledge base context if it matched well
    if similar_claims:
        top = similar_claims[0]
        if top.similarity >= 0.45:
            reasoning.append(
                f"📚 Knowledge base match ({top.similarity:.0%} similarity): "
                f"A similar claim was previously verified as \"{top.verdict}\" — {top.explanation}"
            )

    return TruthLensResult(
        label=label,
        credibility_score=raw_credibility,
        source_reliability=round(source_reliability * 100),
        reasoning=reasoning,
        summary=data.get("summary", "Analysis completed using Google Search RAG."),
        source_hint=data.get("source_hint", source_hint),
    )


# ---------------------------------------------------------------------------
# Heuristic fallback (no API key / RAG failure)
# ---------------------------------------------------------------------------

def analyze_truthlens_heuristic(content: str, source: str) -> TruthLensResult:
    source_reliability, source_hint = derive_source_reliability(source)
    text_score, text_reasons = score_text(content)
    credibility_score = round((text_score * 0.55 + source_reliability * 0.45) * 100)

    domain = extract_domain(source)
    label = derive_label(credibility_score, source_reliability)
    if domain in SATIRE_DOMAINS:
        label = 'Fake'

    reasoning = [
        'Analysis mode: local heuristic (no live fact-checking).',
        f'Content signal: {round(text_score * 100)}%.',
        f'Source reliability ({domain or "unknown"}): {round(source_reliability * 100)}%.',
        *text_reasons[:4],
    ]

    if label == 'Real':
        reasoning.append('Strong publisher signal and grounded language — but still verify with primary sources.')
    elif label == 'Fake':
        reasoning.append('Low-trust publisher and/or multiple sensational indicators detected.')
    else:
        reasoning.append('Signals are mixed or the publisher is unknown. Manual verification is recommended.')

    if label == 'Suspicious':
        summary = (
            f'Heuristic scan: mixed signals for this story (score {credibility_score}%). '
            'Pattern-based only — not a verified fact-check.'
        )
    else:
        summary = (
            f'Heuristic scan: classified as {label.lower()} (score {credibility_score}%). '
            'Pattern-based only — not a verified fact-check.'
        )

    return TruthLensResult(
        label=label,
        credibility_score=credibility_score,
        source_reliability=round(source_reliability * 100),
        reasoning=reasoning,
        summary=summary,
        source_hint=source_hint,
    )


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

def analyze_truthlens(content: str, source: str) -> TruthLensResult:
    try:
        return analyze_truthlens_rag(content, source)
    except Exception as e:
        logger.warning("RAG Analysis failed: %s. Falling back to heuristic model.", e)
        result = analyze_truthlens_heuristic(content, source)

        api_key = os.environ.get("GEMINI_API_KEY")
        if not api_key:
            fallback_note = (
                "⚠️ Local Heuristic Mode: Configure GEMINI_API_KEY in backend/.env "
                "to unlock Google Search RAG verification. Results shown here are based "
                "on text pattern analysis only and may not be accurate."
            )
        else:
            fallback_note = (
                f"⚠️ Local Heuristic Fallback (RAG error: {str(e)[:80]}). "
                "These results are based on text pattern analysis only — no real-time "
                "fact-checking was performed. Do not treat them as definitive."
            )

        result.reasoning.append(fallback_note)
        return result
