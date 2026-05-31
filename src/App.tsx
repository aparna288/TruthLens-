import { useMemo, useState } from 'react';
import { analyzeTruthLens } from './lib/analyzer';
import type { TruthLensResult, TruthLensLabel } from './types';

const BACKEND_URL = 'http://127.0.0.1:9000/api/analyze';
const TIMEOUT_MS = 15_000;
const MIN_CHARS = 20;

const initialContent = `Add a news headline or short article excerpt to analyze:\nExample: "World leaders confirm new joint climate initiative after historic summit."`;

const verdictIcon: Record<TruthLensLabel, string> = {
  Real: '✓',
  Fake: '✕',
  Suspicious: '!',
};

function resultStyle(label: TruthLensLabel) {
  switch (label) {
    case 'Real':
      return 'result-chip real';
    case 'Fake':
      return 'result-chip fake';
    default:
      return 'result-chip suspicious';
  }
}

function ScoreRing({ value, variant = 'credibility' }: { value: number; variant?: 'credibility' | 'source' }) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;

  return (
    <div className="score-ring" aria-hidden="true">
      <svg viewBox="0 0 52 52">
        <circle className="track" cx="26" cy="26" r={radius} />
        <circle
          className={`fill ${variant === 'source' ? 'source' : ''}`}
          cx="26"
          cy="26"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="score-value">{value}%</span>
    </div>
  );
}

async function analyzeStory(content: string, source: string): Promise<TruthLensResult> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const response = await fetch(BACKEND_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, source }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`Backend returned ${response.status}`);
    }

    const data = await response.json();
    const isRAGModel = !data.reasoning.some((r: string) => r.includes('Local Heuristic'));

    return {
      label: data.label,
      credibilityScore: data.credibility_score,
      sourceReliability: data.source_reliability,
      reasoning: data.reasoning,
      summary: data.summary,
      sourceHint: data.source_hint,
      isRAG: isRAGModel,
    };
  } catch (err) {
    console.warn('TruthLens: backend unreachable, using local heuristic fallback.', err);
    const local = analyzeTruthLens(content, source);
    return {
      ...local,
      isRAG: false,
      reasoning: [
        ...local.reasoning,
        '⚠️ Backend unavailable — result is based on local text heuristics only. Start the TruthLens backend for full RAG-grounded analysis.',
      ],
    };
  }
}

function App() {
  const [content, setContent] = useState(initialContent);
  const [source, setSource] = useState('https://');
  const [result, setResult] = useState<TruthLensResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const charLength = content.trim().length;

  const canAnalyze = useMemo(
    () => !isLoading && charLength >= MIN_CHARS && source.trim().length > 8,
    [content, source, isLoading, charLength]
  );

  const handleAnalyze = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await analyzeStory(content.trim(), source.trim());
      setResult(res);
    } catch {
      setError('Analysis failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setContent(initialContent);
    setSource('https://');
    setResult(null);
    setError(null);
  };

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15l-4-4 1.41-1.41L11 14.17l6.59-6.59L19 9l-8 8z" />
            </svg>
          </div>
          <div className="brand-text">
            <strong>TruthLens</strong>
            <span>News credibility verifier</span>
          </div>
        </div>
        <span className="header-badge">RAG-powered analysis</span>
      </header>

      <div className="hero-panel">
        <div className="hero-copy">
          <span className="eyebrow">Verify before you share</span>
          <h1>AI-powered fake news detection with clarity and credibility.</h1>
          <p>
            Classify stories as <strong>Real</strong>, <strong>Fake</strong>, or{' '}
            <strong>Suspicious</strong>. Get a clear explanation, credibility score, and
            source reliability analysis in one lens.
          </p>
        </div>
        <div className="hero-card">
          <div className="card-header">
            <div>
              <h2>Multi-layer truth assessment</h2>
              <p>Text signal + source trust + credibility score.</p>
            </div>
            <span className="badge">Live AI demo</span>
          </div>
          <div className="metrics-grid">
            <div>
              <h3>RAG Grounded</h3>
              <p>Google Search + curated fact-checking knowledge base.</p>
            </div>
            <div>
              <h3>Explainable</h3>
              <p>Readable analysis that explains why the label was chosen.</p>
            </div>
            <div>
              <h3>Transparent</h3>
              <p>See exactly which sources were used to reach the verdict.</p>
            </div>
          </div>
        </div>
      </div>

      <section className="analysis-panel">
        <div className="editor-card glass-card">
          <div className="section-title">
            <h2>TruthLens Input</h2>
            <p>Paste the news item and source you want to verify.</p>
          </div>
          <label>
            <div className="label-row">
              <span>News content</span>
              <span className={`char-count ${charLength >= MIN_CHARS ? 'ready' : ''}`}>
                {charLength} / {MIN_CHARS} min
              </span>
            </div>
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              disabled={isLoading}
            />
          </label>
          <label>
            <span>Source URL or domain</span>
            <input
              value={source}
              onChange={(event) => setSource(event.target.value)}
              placeholder="https://example.com"
              disabled={isLoading}
            />
          </label>
          <div className="button-row">
            <button className="action-button" onClick={handleAnalyze} disabled={!canAnalyze}>
              {isLoading ? (
                <span className="btn-loading">
                  <span className="spinner" /> Verifying…
                </span>
              ) : (
                'Analyze story'
              )}
            </button>
            <button className="secondary-button" onClick={handleReset} disabled={isLoading}>
              Reset
            </button>
          </div>
          {error && <p className="error-note">{error}</p>}
        </div>

        <div className={`result-card glass-card ${result && !isLoading ? 'has-result' : ''}`}>
          <div className="section-title">
            <h2>Analysis output</h2>
            <p>
              {isLoading
                ? 'Running analysis…'
                : result
                  ? 'Verdict ready — review the breakdown below.'
                  : 'Results appear here after analysis.'}
            </p>
          </div>

          {isLoading && (
            <div className="loading-state">
              <div className="loading-spinner" role="status" aria-label="Analyzing" />
              <p>Running RAG verification — searching Google + knowledge base…</p>
            </div>
          )}

          {!isLoading && result && (
            <>
              <div
                className={`model-badge ${result.isRAG ? 'rag' : 'heuristics'}`}
                title={
                  result.isRAG
                    ? 'Result grounded via Google Search + fact-checking knowledge base'
                    : 'Result based on local text heuristics — backend unavailable'
                }
              >
                {result.isRAG ? '⚡ RAG Grounded Model' : '⚠️ Local Heuristic Fallback'}
              </div>

              <div className="status-grid">
                <div className={resultStyle(result.label)}>
                  <span aria-hidden="true">{verdictIcon[result.label]}</span>
                  {result.label}
                </div>
                <div className="score-card">
                  <ScoreRing value={result.credibilityScore} variant="credibility" />
                  <div className="score-meta">
                    <span>Credibility</span>
                    <strong>{result.credibilityScore}%</strong>
                  </div>
                </div>
                <div className="score-card">
                  <ScoreRing value={result.sourceReliability} variant="source" />
                  <div className="score-meta">
                    <span>Source reliability</span>
                    <strong>{result.sourceReliability}%</strong>
                  </div>
                </div>
              </div>

              <div className="output-section">
                <h3>Summary</h3>
                <p>{result.summary}</p>
              </div>

              <div className="output-section">
                <h3>Reasoning</h3>
                <ul>
                  {result.reasoning.map((reason, index) => (
                    <li key={index}>{reason}</li>
                  ))}
                </ul>
              </div>

              <div className="output-section source-insight">
                <h3>Source analysis</h3>
                <p>{result.sourceHint}</p>
              </div>
            </>
          )}

          {!isLoading && !result && (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true">
                🔍
              </div>
              <p>Use TruthLens to scan the news for credibility signals and source strength.</p>
            </div>
          )}
        </div>
      </section>

      <footer className="site-footer">
        <p>
          TruthLens uses heuristics and optional RAG grounding. Always verify critical claims with
          primary sources.
        </p>
        <span>© TruthLens</span>
      </footer>
    </div>
  );
}

export default App;
