/**
 * TruthLens — Background Service Worker
 *
 *  1. Badge management per verdict.
 *  2. Proactive article extraction cache on page load.
 *  3. Analysis result cache for instant popup reopen.
 */

const RESTRICTED_PREFIXES = ['chrome://', 'chrome-extension://', 'edge://', 'about:', 'devtools://'];

function isRestrictedUrl(url) {
  if (!url) return true;
  return RESTRICTED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

function updateBadge(tabId, label) {
  const configs = {
    Real: { text: 'REAL', color: '#1b7a3e' },
    Fake: { text: 'FAKE', color: '#b71c1c' },
    Suspicious: { text: 'WARN', color: '#e65100' },
  };
  const cfg = configs[label] || { text: '?', color: '#555' };
  chrome.action.setBadgeText({ tabId, text: cfg.text });
  chrome.action.setBadgeBackgroundColor({ tabId, color: cfg.color });
}

function clearBadge(tabId) {
  chrome.action.setBadgeText({ tabId, text: '' });
}

function analysisCacheKey(tabId) {
  return `analysis_${tabId}`;
}

function extractionCacheKey(tabId) {
  return `extraction_${tabId}`;
}

async function saveAnalysis(tabId, analysis) {
  await chrome.storage.session.set({ [analysisCacheKey(tabId)]: analysis });
  updateBadge(tabId, analysis.label);
}

async function loadAnalysis(tabId) {
  const result = await chrome.storage.session.get(analysisCacheKey(tabId));
  return result[analysisCacheKey(tabId)] ?? null;
}

async function saveExtraction(tabId, extraction) {
  await chrome.storage.session.set({ [extractionCacheKey(tabId)]: extraction });
}

async function loadExtraction(tabId) {
  const result = await chrome.storage.session.get(extractionCacheKey(tabId));
  const extraction = result[extractionCacheKey(tabId)] ?? null;
  if (!extraction) return null;

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab?.url && extraction.url && extraction.url !== tab.url) return null;

  return extraction;
}

async function clearTabCaches(tabId) {
  await chrome.storage.session.remove([analysisCacheKey(tabId), extractionCacheKey(tabId)]);
  clearBadge(tabId);
}

async function runExtraction(tabId) {
  if (!tabId) return null;

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || isRestrictedUrl(tab.url)) return null;

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['article-extractor.js'],
    });
  } catch {
    // Content script may already be present; continue with inline call.
  }

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => window.TruthLensExtractor?.extractPagePayload?.() ?? null,
  });

  if (result?.analysisText || result?.extractedText) {
    await saveExtraction(tabId, result);
  }

  return result ?? null;
}

async function extractFromTab(tabId) {
  const cached = await loadExtraction(tabId);
  if (cached?.analysisText || cached?.extractedText) return cached;

  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: 'extractNews' });
    if (response?.analysisText || response?.extractedText) {
      await saveExtraction(tabId, response);
      return response;
    }
  } catch {
    // Fall through to programmatic injection.
  }

  return runExtraction(tabId);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return;

  if (message.type === 'saveAnalysis') {
    saveAnalysis(message.tabId, message.analysis).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === 'getAnalysis') {
    loadAnalysis(message.tabId).then((analysis) => sendResponse({ analysis }));
    return true;
  }

  if (message.type === 'getExtraction') {
    loadExtraction(message.tabId).then(async (extraction) => {
      if (extraction?.analysisText?.length >= 20 || extraction?.extractedText?.length >= 20) {
        sendResponse({ extraction });
        return;
      }
      const fresh = await extractFromTab(message.tabId);
      sendResponse({ extraction: fresh });
    });
    return true;
  }

  if (message.type === 'extractPage') {
    extractFromTab(message.tabId).then((extraction) => sendResponse({ extraction }));
    return true;
  }

  if (message.type === 'clearAnalysis') {
    clearTabCaches(message.tabId).then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === 'pageReady' && sender.tab?.id) {
    extractFromTab(sender.tab.id).catch(() => {});
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    clearTabCaches(tabId);
    return;
  }

  if (changeInfo.status === 'complete' && !isRestrictedUrl(tab.url)) {
    // Delay slightly so SPA article bodies finish rendering.
    setTimeout(() => {
      extractFromTab(tabId).catch(() => {});
    }, 900);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearTabCaches(tabId);
});
