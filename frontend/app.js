const storyField = document.getElementById('story');
const sourceField = document.getElementById('source');
const analyzeButton = document.getElementById('analyze');
const clearButton = document.getElementById('clear');
const labelBadge = document.getElementById('label');
const credibilityScoreField = document.getElementById('credibility');
const sourceReliabilityField = document.getElementById('source-reliability');
const summaryField = document.getElementById('summary');
const reasonList = document.getElementById('reason-list');
const sourceHintField = document.getElementById('source-hint');

function updateResult(result) {
  const labelClass = result.label.toLowerCase();
  labelBadge.textContent = result.label;
  labelBadge.className = `status-badge ${labelClass}`;
  credibilityScoreField.textContent = `${result.credibility_score}%`;
  sourceReliabilityField.textContent = `${result.source_reliability}%`;
  summaryField.textContent = result.summary;
  sourceHintField.textContent = result.source_hint;
  reasonList.innerHTML = result.reasoning
    .map((reason) => `<li>${reason}</li>`)
    .join('');
}

function setLoading(isLoading) {
  analyzeButton.textContent = isLoading ? 'Analyzing…' : 'Analyze story';
  analyzeButton.disabled = isLoading;
}

async function analyzeStory() {
  const story = storyField.value.trim();
  const source = sourceField.value.trim();

  if (!story || story.length < 20) {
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
      body: JSON.stringify({ content: story, source })
    });

    if (!response.ok) {
      throw new Error('Failed to analyze story.');
    }

    const result = await response.json();
    updateResult(result);
  } catch (error) {
    alert(error.message || 'Unable to analyze story.');
  } finally {
    setLoading(false);
  }
}

function clearForm() {
  storyField.value = '';
  sourceField.value = '';
  labelBadge.textContent = 'Pending';
  labelBadge.className = 'status-badge';
  credibilityScoreField.textContent = '--%';
  sourceReliabilityField.textContent = '--%';
  summaryField.textContent = 'Enter text and source to see the TruthLens result.';
  sourceHintField.textContent = 'The source reliability hint appears here after analysis.';
  reasonList.innerHTML = '<li>Transparent reasoning appears here.</li>';
}

analyzeButton.addEventListener('click', analyzeStory);
clearButton.addEventListener('click', clearForm);
