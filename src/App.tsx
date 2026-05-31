import { useMemo, useState } from 'react';
import { analyzeTruthLens } from './lib/analyzer';
import type { TruthLensResult } from './types';

const initialContent = `Add a news headline or short article excerpt to analyze:
Example: "World leaders confirm new joint climate initiative after historic summit."`;

function resultStyle(label: TruthLensResult['label']) {
  switch (label) {
    case 'Real':
      return 'result-chip real';
    case 'Fake':
      return 'result-chip fake';
    default:
      return 'result-chip suspicious';
  }
}

function App() {
  const [content, setContent] = useState(initialContent);
  const [source, setSource] = useState('https://');
  const [result, setResult] = useState<TruthLensResult | null>(null);

  const canAnalyze = useMemo(() => content.trim().length > 20 && source.trim().length > 8, [content, source]);

  const handleAnalyze = () => {
    setResult(analyzeTruthLens(content, source));
  };

  const handleReset = () => {
    setContent(initialContent);
    setSource('https://');
    setResult(null);
  };

  return (
    <div className="app-shell">
      <div className="hero-panel">
        <div className="hero-copy">
          <span className="eyebrow">TruthLens</span>
          <h1>AI-powered fake news detection with clarity and credibility.</h1>
          <p>
            Classify stories as <strong>Real</strong>, <strong>Fake</strong>, or <strong>Suspicious</strong>. Get a clear explanation, a credibility score, and source reliability analysis in one lens.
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
              <h3>Trust</h3>
              <p>Real-time story evaluation with transparent reasoning.</p>
            </div>
            <div>
              <h3>Clean UI</h3>
              <p>Futuristic visual system with crisp data panels.</p>
            </div>
            <div>
              <h3>Explainable</h3>
              <p>Readable analysis that explains why the label was chosen.</p>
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
            <span>News content</span>
            <textarea value={content} onChange={(event) => setContent(event.target.value)} />
          </label>
          <label>
            <span>Source URL or domain</span>
            <input value={source} onChange={(event) => setSource(event.target.value)} placeholder="https://example.com" />
          </label>
          <div className="button-row">
            <button className="action-button" onClick={handleAnalyze} disabled={!canAnalyze}>
              Analyze story
            </button>
            <button className="secondary-button" onClick={handleReset}>
              Reset
            </button>
          </div>
        </div>

        <div className="result-card glass-card">
          <div className="section-title">
            <h2>Analysis output</h2>
            <p>Results appear here after analysis.</p>
          </div>

          {result ? (
            <>
              <div className="status-grid">
                <div className={resultStyle(result.label)}>{result.label}</div>
                <div className="score-badge">
                  <span>Credibility</span>
                  <strong>{result.credibilityScore}%</strong>
                </div>
                <div className="source-badge">
                  <span>Source reliability</span>
                  <strong>{result.sourceReliability}%</strong>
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
          ) : (
            <div className="empty-state">
              <p>Use TruthLens to scan the news for credibility signals and source strength.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default App;
