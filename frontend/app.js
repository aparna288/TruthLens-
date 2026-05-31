const storyField = document.getElementById('story');
const sourceField = document.getElementById('source');
const analyzeButton = document.getElementById('analyze');
const analyzeLabel = document.getElementById('analyze-label');
const clearButton = document.getElementById('clear');
const charCount = document.getElementById('char-count');
const resultCard = document.getElementById('result-card');
const resultContent = document.getElementById('result-content');
const resultSubtitle = document.getElementById('result-subtitle');
const siteHeader = document.getElementById('site-header');

const MIN_CHARS = 20;

const verdictIcon = {
  Real: '✓',
  Fake: '✕',
  Suspicious: '!',
};

function scoreRing(value, variant = 'credibility') {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;

  return `
    <div class="score-ring" aria-hidden="true">
      <svg viewBox="0 0 52 52">
        <circle class="track" cx="26" cy="26" r="${radius}" />
        <circle
          class="fill ${variant === 'source' ? 'source' : ''}"
          cx="26"
          cy="26"
          r="${radius}"
          stroke-dasharray="${circumference}"
          stroke-dashoffset="${offset}"
        />
      </svg>
      <span class="score-value">${value}%</span>
    </div>
  `;
}

function renderResult(result) {
  const labelClass = result.label.toLowerCase();
  const icon = verdictIcon[result.label] || '•';

  resultCard.classList.add('has-result');
  resultSubtitle.textContent = 'Verdict ready — review the breakdown below.';

  resultContent.innerHTML = `
    <div class="status-panel">
      <div class="status-badge ${labelClass}">
        <span aria-hidden="true">${icon}</span>
        ${result.label}
      </div>
      <div class="score-card">
        ${scoreRing(result.credibility_score, 'credibility')}
        <div class="score-meta">
          <span>Credibility</span>
          <strong>${result.credibility_score}%</strong>
        </div>
      </div>
      <div class="score-card">
        ${scoreRing(result.source_reliability, 'source')}
        <div class="score-meta">
          <span>Source reliability</span>
          <strong>${result.source_reliability}%</strong>
        </div>
      </div>
    </div>

    <div class="output-block">
      <h3>Summary</h3>
      <p>${result.summary}</p>
    </div>

    <div class="output-block">
      <h3>Reasoning</h3>
      <ul class="reason-list">
        ${result.reasoning.map((reason) => `<li>${reason}</li>`).join('')}
      </ul>
    </div>

    <div class="output-block source-block">
      <h3>Source insight</h3>
      <p>${result.source_hint}</p>
    </div>
  `;
}

function renderLoading() {
  resultCard.classList.remove('has-result');
  resultSubtitle.textContent = 'Running analysis…';
  resultContent.innerHTML = `
    <div class="loading-state">
      <div class="loading-ring" role="status" aria-label="Analyzing"></div>
      <p>Scoring credibility and checking source reliability…</p>
    </div>
  `;
}

function renderEmpty() {
  resultCard.classList.remove('has-result');
  resultSubtitle.textContent = 'Review the classification, score, and reasoning.';
  resultContent.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon" aria-hidden="true">🔍</div>
      <p>Enter news content and a source URL, then run analysis to see your credibility report.</p>
    </div>
  `;
}

function updateCharCount() {
  const length = storyField.value.trim().length;
  charCount.textContent = `${length} / ${MIN_CHARS} min`;
  charCount.classList.toggle('ready', length >= MIN_CHARS);
  updateAnalyzeState();
}

function updateAnalyzeState() {
  const canAnalyze =
    storyField.value.trim().length >= MIN_CHARS && sourceField.value.trim().length > 0;
  analyzeButton.disabled = !canAnalyze;
}

function setLoading(isLoading) {
  analyzeLabel.textContent = isLoading ? 'Analyzing…' : 'Analyze story';
  analyzeButton.disabled = isLoading;
  storyField.disabled = isLoading;
  sourceField.disabled = isLoading;
  clearButton.disabled = isLoading;

  if (isLoading) {
    renderLoading();
  }
}

async function analyzeStory() {
  const story = storyField.value.trim();
  const source = sourceField.value.trim();

  if (story.length < MIN_CHARS) {
    alert('Please paste at least one paragraph of news content to analyze.');
    return;
  }
  if (!source) {
    alert('Please enter the source URL or domain.');
    return;
  }

  setLoading(true);
  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: story, source }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => null);
      const message = errorData?.detail || `HTTP ${response.status} ${response.statusText}`;
      throw new Error(message);
    }

    const result = await response.json();
    renderResult(result);
  } catch (error) {
    console.error('Analysis error:', error);
    renderEmpty();
    alert(error.message || 'Unable to analyze story.');
  } finally {
    analyzeButton.disabled = false;
    storyField.disabled = false;
    sourceField.disabled = false;
    clearButton.disabled = false;
    analyzeLabel.textContent = 'Analyze story';
    updateAnalyzeState();
  }
}

function clearForm() {
  storyField.value = '';
  sourceField.value = '';
  updateCharCount();
  renderEmpty();
}

storyField.addEventListener('input', updateCharCount);
sourceField.addEventListener('input', updateAnalyzeState);
analyzeButton.addEventListener('click', analyzeStory);
clearButton.addEventListener('click', clearForm);

window.addEventListener('scroll', () => {
  siteHeader.classList.toggle('scrolled', window.scrollY > 8);
});

updateCharCount();
renderEmpty();
