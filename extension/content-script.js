/**
 * TruthLens — Content Script
 *
 * Runs on every page at document_idle.
 * Responds to extraction requests from the popup/background service worker.
 */

function respondWithPayload(sendResponse) {
  const payload = window.TruthLensExtractor?.extractPagePayload?.();
  sendResponse(payload || null);
  return true;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message?.type) return;

  if (message.type === 'extractNews' || message.type === 'extractAndAnalyze') {
    return respondWithPayload(sendResponse);
  }
});

// Notify background that a fresh page is ready for extraction caching.
if (document.readyState === 'complete' || document.readyState === 'interactive') {
  chrome.runtime.sendMessage({ type: 'pageReady' }).catch(() => {});
} else {
  window.addEventListener('DOMContentLoaded', () => {
    chrome.runtime.sendMessage({ type: 'pageReady' }).catch(() => {});
  }, { once: true });
}
