function findArticleText() {
  const article = document.querySelector('article');
  const main = document.querySelector('main');
  const selectors = ['article', 'main', '[role="article"]', '.article', '.post', '.content'];

  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (element) {
      const paragraphs = Array.from(element.querySelectorAll('p'))
        .map((p) => p.textContent || '')
        .filter((text) => text.trim().length > 50);
      if (paragraphs.length) {
        return paragraphs.join('\n\n');
      }
    }
  }

  const bodyParagraphs = Array.from(document.body.querySelectorAll('p'))
    .map((p) => p.textContent || '')
    .filter((text) => text.trim().length > 50);

  return bodyParagraphs.slice(0, 8).join('\n\n');
}

function findPageTitle() {
  const metaTitle = document.querySelector('meta[property="og:title"]') || document.querySelector('meta[name="twitter:title"]');
  if (metaTitle && metaTitle.getAttribute('content')) {
    return metaTitle.getAttribute('content');
  }
  return document.title || '';
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'extractNews') {
    const extractedText = findArticleText();
    sendResponse({
      title: findPageTitle(),
      url: window.location.href,
      extractedText,
      source: window.location.hostname
    });
  }
});
