"""
TruthLens Knowledge Base
========================
In-process semantic retrieval store using sentence-transformers + numpy.

No external vector database required — the corpus (35 entries) is small
enough to fit entirely in memory.  Embeddings are computed once on startup
and stored as a numpy matrix; queries are answered with cosine similarity.

Falls back gracefully (returns empty list) if sentence-transformers is not
installed.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Optional

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Curated knowledge base — 35 entries covering major hoax categories
# ---------------------------------------------------------------------------

CURATED_ENTRIES: list[dict] = [
    # Health / Medical misinformation
    {"claim": "5G towers spread the COVID-19 coronavirus", "verdict": "Fake",
     "explanation": "5G is radio-wave technology and cannot transmit or carry viruses. Debunked by WHO, CDC, and multiple peer-reviewed studies.", "category": "health"},
    {"claim": "COVID-19 vaccines contain microchips to track people", "verdict": "Fake",
     "explanation": "No microchips in vaccines. Confirmed false by FDA, EMA, and multiple fact-checkers.", "category": "health"},
    {"claim": "Drinking bleach or chlorine dioxide cures COVID-19", "verdict": "Fake",
     "explanation": "Drinking bleach is lethal. FDA issued multiple emergency warnings.", "category": "health"},
    {"claim": "Vaccines cause autism in children", "verdict": "Fake",
     "explanation": "The original 1998 Wakefield study was retracted; dozens of large-scale studies find no link.", "category": "health"},
    {"claim": "Ivermectin is an effective treatment for COVID-19", "verdict": "Suspicious",
     "explanation": "Large RCTs found no significant benefit. WHO and FDA do not recommend it for COVID-19 outside trials.", "category": "health"},
    {"claim": "The flu vaccine gives you the flu", "verdict": "Fake",
     "explanation": "Flu vaccines use inactivated viruses that cannot cause infection.", "category": "health"},
    {"claim": "Natural immunity from COVID is always better than vaccine immunity", "verdict": "Suspicious",
     "explanation": "Evidence is mixed; hybrid immunity is strongest. Vaccination is safer than relying on infection.", "category": "health"},
    {"claim": "Cell phones cause brain cancer due to radiation", "verdict": "Suspicious",
     "explanation": "Multiple large studies found no consistent link. WHO classifies RF as Group 2B — same as coffee.", "category": "health"},
    {"claim": "Shaving makes hair grow back thicker and darker", "verdict": "Fake",
     "explanation": "Shaving has no effect on follicle diameter, growth rate, or pigmentation.", "category": "health"},

    # Political misinformation
    {"claim": "The 2020 US presidential election was stolen through widespread voter fraud", "verdict": "Fake",
     "explanation": "Over 60 court cases dismissed. CISA, FBI, and officials from both parties confirmed the election was secure.", "category": "politics"},
    {"claim": "Voting machines were hacked and flipped votes in the 2020 election", "verdict": "Fake",
     "explanation": "CISA and independent audits found no evidence. Dominion won a $787.5 million defamation settlement against Fox News.", "category": "politics"},
    {"claim": "George Soros controls world governments and finances all liberal protests", "verdict": "Fake",
     "explanation": "A debunked antisemitic conspiracy theory. Soros funds some advocacy groups through Open Society Foundations.", "category": "politics"},
    {"claim": "Obama was born in Kenya and is not a US citizen", "verdict": "Fake",
     "explanation": "Obama was born in Honolulu, Hawaii. Confirmed by birth certificate and multiple courts.", "category": "politics"},

    # Science denial
    {"claim": "The Earth is flat and NASA is hiding it", "verdict": "Fake",
     "explanation": "Earth's spherical shape confirmed for 2,000+ years by physics, satellites, and circumnavigation.", "category": "science"},
    {"claim": "Climate change is a hoax invented by scientists for grant money", "verdict": "Fake",
     "explanation": "97%+ of climate scientists agree human-caused warming is real, based on multiple independent datasets.", "category": "science"},
    {"claim": "Chemtrails from planes are chemical agents sprayed on the population", "verdict": "Fake",
     "explanation": "Contrails are water vapor condensation. 77 of 77 atmospheric scientists surveyed rejected the chemtrail conspiracy.", "category": "science"},
    {"claim": "GMO foods cause cancer and are poisonous", "verdict": "Fake",
     "explanation": "No credible scientific evidence links GMOs to cancer. WHO and hundreds of studies find them safe.", "category": "science"},
    {"claim": "The moon landing was faked by NASA and filmed in a studio", "verdict": "Fake",
     "explanation": "Confirmed by Soviet tracking (Cold War adversary), retroreflectors on the moon, and non-US lab analysis.", "category": "science"},

    # Financial / Economic misinformation
    {"claim": "The Great Reset is a secret globalist plan to abolish private property", "verdict": "Fake",
     "explanation": "The WEF Great Reset is a post-COVID recovery framework. The 'you will own nothing' misquote came from a speculative essay.", "category": "economics"},
    {"claim": "The Federal Reserve is secretly owned by the Rothschild family", "verdict": "Fake",
     "explanation": "The Fed is a quasi-governmental entity. Board members are presidential appointees confirmed by the Senate.", "category": "economics"},
    {"claim": "Bitcoin is anonymous and used primarily for criminal activity", "verdict": "Suspicious",
     "explanation": "Bitcoin is pseudonymous. Chainalysis found illicit crypto activity was ~0.34% of transactions in 2023.", "category": "economics"},

    # Social / Viral misinformation
    {"claim": "Eating Tide Pods gives you a high and is safe if done carefully", "verdict": "Fake",
     "explanation": "Tide Pods cause severe chemical burns, seizures, and death. Poison Control Centers issued emergency warnings.", "category": "social"},
    {"claim": "You can charge your iPhone in the microwave", "verdict": "Fake",
     "explanation": "A long-running hoax. Microwaving a phone destroys it and can cause fire. Apple confirmed this is dangerous.", "category": "technology"},

    # War / Conflict misinformation
    {"claim": "Ukraine bioweapons labs were discovered and funded by the US Pentagon", "verdict": "Suspicious",
     "explanation": "US-funded labs exist for public health under Cooperative Threat Reduction. They are not bioweapon production facilities.", "category": "geopolitics"},
    {"claim": "NATO secretly planned the Russian invasion of Ukraine", "verdict": "Fake",
     "explanation": "No credible evidence. NATO is defensive. Multiple intelligence reports confirm Russia planned and initiated the invasion.", "category": "geopolitics"},

    # Satire sources
    {"claim": "The Onion reports that Congress passes law requiring all citizens to enjoy themselves", "verdict": "Fake",
     "explanation": "The Onion is a satirical publication. All its content is intentionally fictional.", "category": "satire"},
    {"claim": "Babylon Bee reports that Democrats vote to replace all police with empathy counselors", "verdict": "Fake",
     "explanation": "Babylon Bee is a conservative satire site. Its articles are intentionally fictional.", "category": "satire"},

    # AI / Technology misinformation
    {"claim": "AI will become sentient and take over the world by 2025", "verdict": "Suspicious",
     "explanation": "No current AI has general intelligence. AGI timelines are highly uncertain. This is speculative.", "category": "technology"},
    {"claim": "ChatGPT and AI chatbots are recording all your conversations and selling them", "verdict": "Suspicious",
     "explanation": "Conversations may be used for training per ToS, but selling to third parties is not documented.", "category": "technology"},

    # Reliable reporting patterns (Real examples)
    {"claim": "Scientists at CERN confirmed the existence of the Higgs boson particle", "verdict": "Real",
     "explanation": "Confirmed in 2012 by ATLAS and CMS experiments. Published in peer-reviewed journals. 2013 Nobel Prize in Physics.", "category": "science"},
    {"claim": "The WHO declared COVID-19 a global pandemic on March 11 2020", "verdict": "Real",
     "explanation": "WHO Director-General officially declared COVID-19 a pandemic on March 11, 2020. Confirmed by official WHO press release.", "category": "health"},
    {"claim": "Apple announced a new iPhone model at their annual September event", "verdict": "Real",
     "explanation": "Apple holds annual iPhone announcement events in September. Live-streamed and confirmed by multiple tech outlets.", "category": "technology"},
    {"claim": "The United Nations Security Council passed a resolution condemning the attack", "verdict": "Real",
     "explanation": "UNSC resolutions are publicly archived at un.org. Reports from Reuters, AP, BBC are generally reliable.", "category": "geopolitics"},
]


# ---------------------------------------------------------------------------
# Result type
# ---------------------------------------------------------------------------

@dataclass
class RetrievedEntry:
    claim: str
    verdict: str
    explanation: str
    category: str
    similarity: float


# ---------------------------------------------------------------------------
# KnowledgeBase — sentence-transformers + numpy cosine similarity
# ---------------------------------------------------------------------------

class KnowledgeBase:
    """
    In-memory semantic retrieval using sentence-transformers.

    Embeddings are computed once at startup.  For 35 entries this takes
    ~1-2 seconds on first run; subsequent calls are instant.

    Falls back gracefully if sentence-transformers is not installed.
    """

    _instance: Optional["KnowledgeBase"] = None

    def __init__(self) -> None:
        self._available = False
        self._model = None
        self._embeddings = None   # shape: (N, D)  numpy float32 array
        self._entries = CURATED_ENTRIES
        self._try_init()

    def _try_init(self) -> None:
        try:
            import numpy as np
            from sentence_transformers import SentenceTransformer

            logger.info("Loading sentence-transformer model (all-MiniLM-L6-v2)…")
            self._model = SentenceTransformer("all-MiniLM-L6-v2")

            # Encode all claims once
            claims = [e["claim"] for e in self._entries]
            raw = self._model.encode(claims, convert_to_numpy=True, show_progress_bar=False)

            # L2-normalise so cosine sim = dot product
            norms = np.linalg.norm(raw, axis=1, keepdims=True)
            norms = np.where(norms == 0, 1e-9, norms)
            self._embeddings = (raw / norms).astype(np.float32)
            self._np = np

            self._available = True
            logger.info("KnowledgeBase ready — %d entries indexed.", len(self._entries))

        except ImportError:
            logger.warning(
                "sentence-transformers or numpy not installed. "
                "RAG knowledge retrieval disabled. Install with: "
                "pip install sentence-transformers"
            )
        except Exception as exc:
            logger.warning("KnowledgeBase init failed: %s", exc)

    @property
    def is_available(self) -> bool:
        return self._available

    def retrieve(self, query: str, k: int = 3) -> list[RetrievedEntry]:
        """Return top-k semantically similar entries for the query."""
        if not self._available:
            return []

        try:
            np = self._np
            q_raw = self._model.encode([query], convert_to_numpy=True, show_progress_bar=False)
            q_norm = q_raw / max(float(np.linalg.norm(q_raw)), 1e-9)
            q_norm = q_norm.astype(np.float32)

            # Cosine similarities via dot product (embeddings are pre-normalised)
            sims = (self._embeddings @ q_norm.T).flatten()

            # Top-k indices (descending)
            top_k = int(min(k, len(self._entries)))
            indices = np.argsort(sims)[::-1][:top_k]

            results: list[RetrievedEntry] = []
            for idx in indices:
                entry = self._entries[int(idx)]
                results.append(
                    RetrievedEntry(
                        claim=entry["claim"],
                        verdict=entry["verdict"],
                        explanation=entry["explanation"],
                        category=entry["category"],
                        similarity=round(float(sims[idx]), 3),
                    )
                )
            return results

        except Exception as exc:
            logger.warning("Knowledge base retrieval failed: %s", exc)
            return []


# ---------------------------------------------------------------------------
# Singleton accessor
# ---------------------------------------------------------------------------

def get_knowledge_base() -> KnowledgeBase:
    if KnowledgeBase._instance is None:
        KnowledgeBase._instance = KnowledgeBase()
    return KnowledgeBase._instance
