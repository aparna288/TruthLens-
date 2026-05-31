const statusPill = document.getElementById('status-pill');
const storyInput = document.getElementById('story-input');
const sourceInput = document.getElementById('source-input');
const analyzeBtn = document.getElementById('analyze-btn');
const refreshBtn = document.getElementById('refresh-btn');
const resultPanel = document.getElementById('result-panel');
const resultLabel = document.getElementById('result-label');
const credibilityScore = document.getElementById('credibility-score');
const sourceScore = document.getElementById('source-score');
const summaryText = document.getElementById('summary-text');
const reasonList = document.getElementById('reason-list');
const sourceHint = document.getElementById('source-hint');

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
const trustedTerms = [
  'according to',
  'reported',
  'confirmed',
  'official',
  'statement',
  'data',
  'research'
];

function normalizeText(text) {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function deriveSourceReliability(source) {
  const normalized = source.trim().toLowerCase();
  const domain = normalized.replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];

  const known = {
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
  };

  if (!domain) {
    return {
      score: 0.55,
      hint: 'No source domain provided. Defaulting to a cautious reliability estimate.'
    };
  }

  const knownScore = known[domain];
  if (typeof knownScore === 'number') {
    return {
      score: knownScore,
      hint: `Recognized source domain ${domain}. Reliability is estimated from editorial history and trust metrics.`
    };
  }

  const brandSignal = domain.endsWith('.edu') || domain.endsWith('.gov') ? 0.82 : 0.55;
  return {
    score: brandSignal,
    hint: `Unknown or independent source domain ${domain}. The system assigns a conservative reliability estimate.`
  };
}

function scoreText(content) {
  const normalized = normalizeText(content);
  const reasons = [];
  let score = 0.7;

  suspiciousTerms.forEach((term) => {
    if (normalized.includes(term)) {
      score -= 0.08;
      reasons.push(`Detected clickbait or sensational language: "${term}".`);
    }
  });

  trustedTerms.forEach((term) => {
    if (normalized.includes(term)) {
      score += 0.05;
      reasons.push(`Found evidence-oriented phrasing: "${term}".`);
    }
  });

  const capsCount = (content.match(/[A-Z]{3,}/g) || []).length;
  if (capsCount >= 2) {
    score -= 0.06;
    reasons.push('Multiple uppercase phrases suggest sensational framing.');
  }

  const punctuationFlags = (content.match(/[!?]/g) || []).length;
  if (punctuationFlags >= 3) {
    score -= 0.05;
    reasons.push('Excessive punctuation may indicate exaggerated claims.');
  }

  if (/"/.test(content)) {
    score += 0.04;
    reasons.push('Quoted statements can imply direct attribution or source references.');
  }

  if (/(\d+%|\b\d{2,}\b|\b\d+\s+(million|billion|thousand)\b)/i.test(content)) {
    score += 0.04;
    reasons.push('Numeric evidence improves plausibility of the report.');
  }

  score = Math.min(0.98, Math.max(0.08, score));
  return { score, reasons };
}

function analyzeTruthLens(content, source) {
  const { score: sourceReliability, hint } = deriveSourceReliability(source);
  const { score: textScore, reasons } = scoreText(content);
  const credibilityScore = Math.round((textScore * 0.6 + sourceReliability * 0.4) * 100);

  let label = 'Suspicious';
  if (credibilityScore >= 75) {
    label = 'Real';
  } else if (credibilityScore <= 40) {
    label = 'Fake';
  }

  const summary = `TruthLens classifies this story as ${label.toLowerCase()} with a credibility score of ${credibilityScore}%.`;
  const reasoning = [
    `Content signal: ${(textScore * 100).toFixed(0)}%.`,
    `Source reliability: ${(sourceReliability * 100).toFixed(0)}%.`,
    ...reasons.slice(0, 4)
  ];

  if (label === 'Real') {
    reasoning.push('The story uses grounded language and matches a strong source signal.');
  } else if (label === 'Fake') {
    reasoning.push('The content has multiple sensational or unreliable indicators.');
  } else {
    reasoning.push('Mixed signals mean additional verification is recommended.');
  }

  return {
    label,
    credibilityScore,
    sourceReliability: Math.round(sourceReliability * 100),
    reasoning,
    summary,
    sourceHint: hint
  };
}

function setStatus(text) {
  statusPill.textContent = text;
}

function setResult(result) {
  resultPanel.hidden = false;
  resultLabel.textContent = result.label;
  resultLabel.className = `result-chip ${result.label.toLowerCase()}`;
  credibilityScore.textContent = `${result.credibilityScore}%`;
  sourceScore.textContent = `${result.sourceReliability}%`;
  summaryText.textContent = result.summary;
  sourceHint.textContent = result.sourceHint;
  reasonList.innerHTML = result.reasoning.map((item) => `<li>${item}</li>`).join('');
}

function extractTextFromPage(data) {
  const articleText = data.extractedText || '';
  const pageTitle = data.title || '';
  const pageUrl = data.url || '';

  storyInput.value = articleText || pageTitle || '';
  sourceInput.value = pageUrl || '';
  setStatus(articleText ? 'Page content loaded' : 'No article text found — paste manually.');
}

function analyzeCurrentStory() {
  const article = storyInput.value.trim();
  const source = sourceInput.value.trim();
  if (!article || article.length < 20) {
    setStatus('Paste or load a longer story first.');
    return;
  }

  const result = analyzeTruthLens(article, source);
  setResult(result);
  setStatus('Analysis complete');
}

function fetchPageData() {
  setStatus('Fetching page content...');
  resultPanel.hidden = true;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs.length || !tabs[0].id) {
      setStatus('Could not connect to the active tab.');
      return;
    }

    chrome.tabs.sendMessage(tabs[0].id, { type: 'extractNews' }, (response) => {
      if (chrome.runtime.lastError) {
        setStatus('Page extraction unavailable on this site.');
        return;
      }
      extractTextFromPage(response || {});
    });
  });
}

analyzeBtn.addEventListener('click', analyzeCurrentStory);
refreshBtn.addEventListener('click', fetchPageData);

window.addEventListener('load', () => {
  fetchPageData();
});
