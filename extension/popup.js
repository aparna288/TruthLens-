/**
 * TruthLens — Popup Controller
 *
 * Auto-analysis flow on popup open:
 *  1. Load cached extraction (title, author, URL, article body).
 *  2. Load cached analysis if available.
 *  3. Otherwise extract from the active tab and analyze automatically.
 */

const statusPill = document.getElementById('status-pill');
const storyInput = document.getElementById('story-input');
const sourceInput = document.getElementById('source-input');
const analyzeBtn = document.getElementById('analyze-btn');
const refreshBtn = document.getElementById('refresh-btn');
const resultPanel = document.getElementById('result-panel');
const loadingPanel = document.getElementById('loading-panel');
const emptyPanel = document.getElementById('empty-panel');
const resultLabel = document.getElementById('result-label');
const credibilityScore = document.getElementById('credibility-score');
const sourceScore = document.getElementById('source-score');
const summaryText = document.getElementById('summary-text');
const reasonList = document.getElementById('reason-list');
const sourceHint = document.getElementById('source-hint');
const modelBadge = document.getElementById('model-badge');
const loadingMsg = document.getElementById('loading-msg');
const metaPanel = document.getElementById('meta-panel');
const metaTitle = document.getElementById('meta-title');
const metaAuthor = document.getElementById('meta-author');
const metaDate = document.getElementById('meta-date');
const metaSite = document.getElementById('meta-site');

const MIN_ANALYSIS_CHARS = 20;
const verdictIcon = { Real: '✓', Fake: '✕', Suspicious: '!' };

function setStatus(text) {
  statusPill.textContent = text;
}

function showPanel(name) {
  loadingPanel.hidden = name !== 'loading';
  resultPanel.hidden = name !== 'result';
  emptyPanel.hidden = name !== 'empty';
}

function setLoadingMessage(msg) {
  if (loadingMsg) loadingMsg.textContent = msg;
}

function setAnalyzeDisabled(disabled) {
  analyzeBtn.disabled = disabled;
  refreshBtn.disabled = disabled;
  storyInput.disabled = disabled;
  sourceInput.disabled = disabled;
}

function sendRuntimeMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response ?? null);
    });
  });
}

function formatMetaValue(value) {
  const text = (value || '').trim();
  return text || '—';
}

function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getAnalysisText(pageData) {
  if (!pageData) return '';
  if (pageData.analysisText?.trim()) return pageData.analysisText.trim();
  if (pageData.extractedText?.trim()) return pageData.extractedText.trim();
  return '';
}

function populateFields(pageData, tabUrl = '') {
  const analysisText = getAnalysisText(pageData);
  storyInput.value = analysisText || pageData?.title || '';
  sourceInput.value = pageData?.url || tabUrl || '';

  const hasMeta = Boolean(
    pageData?.title || pageData?.author || pageData?.publishedDate || pageData?.siteName || pageData?.source
  );

  metaPanel.hidden = !hasMeta;
  metaTitle.textContent = formatMetaValue(pageData?.title);
  metaAuthor.textContent = formatMetaValue(pageData?.author);
  metaDate.textContent = formatDate(pageData?.publishedDate);
  metaSite.textContent = formatMetaValue(pageData?.siteName || pageData?.source);
}

function renderResult(result) {
  showPanel('result');

  const icon = verdictIcon[result.label] || '•';
  resultLabel.innerHTML = `<span aria-hidden="true">${icon}</span> ${result.label}`;
  resultLabel.className = `result-chip ${result.label.toLowerCase()}`;
  credibilityScore.textContent = `${result.credibilityScore}%`;
  sourceScore.textContent = `${result.sourceReliability}%`;
  summaryText.textContent = result.summary;
  sourceHint.textContent = result.sourceHint;
  reasonList.innerHTML = result.reasoning.map((item) => `<li>${item}</li>`).join('');

  if (result.isRAG) {
    modelBadge.textContent = '⚡ RAG fact-checked (Google Search)';
    modelBadge.className = 'model-badge rag';
  } else if (result.analysisMode === 'heuristic-fallback') {
    modelBadge.textContent = '⚠️ Heuristic fallback — RAG unavailable';
    modelBadge.className = 'model-badge heuristic';
  } else {
    modelBadge.textContent = '⚠️ Heuristic only — not fact-checked';
    modelBadge.className = 'model-badge heuristic';
  }
}

function getCurrentTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve(tabs[0] ?? null);
    });
  });
}

async function fetchExtraction(tabId) {
  const response = await sendRuntimeMessage({ type: 'getExtraction', tabId });
  return response?.extraction ?? null;
}

async function forceExtract(tabId) {
  const response = await sendRuntimeMessage({ type: 'extractPage', tabId });
  return response?.extraction ?? null;
}

async function runAnalysis(article, source, tabId) {
  setStatus('Analyzing…');
  showPanel('loading');
  setLoadingMessage('Searching Google + fact-checking knowledge base…');
  setAnalyzeDisabled(true);

  try {
    const result = await asyncAnalyzeTruthLens(article, source);
    renderResult(result);
    setStatus(result.isRAG ? 'Done — RAG verified' : 'Done — heuristic mode');

    if (tabId) {
      await sendRuntimeMessage({ type: 'saveAnalysis', tabId, analysis: result });
    }
  } catch (err) {
    console.error('TruthLens analysis error:', err);
    setStatus('Analysis failed — try again');
    showPanel('empty');
  } finally {
    setAnalyzeDisabled(false);
  }
}

async function autoAnalyze() {
  const tab = await getCurrentTab();
  if (!tab?.id) {
    setStatus('Cannot access this tab');
    showPanel('empty');
    return;
  }

  const tabId = tab.id;

  setStatus('Loading…');
  showPanel('loading');
  setLoadingMessage('Extracting article and metadata…');
  setAnalyzeDisabled(true);

  const cachedAnalysis = await sendRuntimeMessage({ type: 'getAnalysis', tabId });
  const pageData = (await fetchExtraction(tabId)) || (await forceExtract(tabId));

  populateFields(pageData, tab.url);

  if (cachedAnalysis?.analysis) {
    renderResult(cachedAnalysis.analysis);
    setStatus(
      cachedAnalysis.analysis.isRAG ? 'Auto-verified (RAG)' : 'Auto-verified (heuristic)'
    );
    setAnalyzeDisabled(false);
    return;
  }

  const analysisText = getAnalysisText(pageData);
  if (!analysisText || analysisText.length < MIN_ANALYSIS_CHARS) {
    setStatus('No article found — paste text manually');
    showPanel('empty');
    setAnalyzeDisabled(false);
    return;
  }

  await runAnalysis(analysisText, sourceInput.value.trim() || tab.url || '', tabId);
}

analyzeBtn.addEventListener('click', async () => {
  const article = storyInput.value.trim();
  const source = sourceInput.value.trim();

  if (!article || article.length < MIN_ANALYSIS_CHARS) {
    setStatus('Add more text to analyze');
    return;
  }

  const tab = await getCurrentTab();
  await runAnalysis(article, source, tab?.id ?? null);
});

refreshBtn.addEventListener('click', async () => {
  const tab = await getCurrentTab();
  if (!tab?.id) {
    autoAnalyze();
    return;
  }

  await sendRuntimeMessage({ type: 'clearAnalysis', tabId: tab.id });
  setStatus('Re-extracting page…');
  showPanel('loading');
  setLoadingMessage('Refreshing article extraction…');
  setAnalyzeDisabled(true);

  const pageData = await forceExtract(tab.id);
  populateFields(pageData, tab.url);

  const analysisText = getAnalysisText(pageData);
  if (!analysisText || analysisText.length < MIN_ANALYSIS_CHARS) {
    setStatus('No article found — paste text manually');
    showPanel('empty');
    setAnalyzeDisabled(false);
    return;
  }

  await runAnalysis(analysisText, sourceInput.value.trim() || tab.url || '', tab.id);
});

window.addEventListener('load', autoAnalyze);
