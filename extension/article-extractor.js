/**
 * TruthLens — Article Extractor
 *
 * Standalone extraction module (no Chrome APIs).
 * Loaded before content-script.js and injectable via chrome.scripting.executeScript.
 */
(function (global) {
  const NOISE_SELECTORS = [
    'nav', 'header', 'footer', 'aside', 'script', 'style', 'noscript',
    '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
    '.nav', '.navbar', '.menu', '.sidebar', '.ad', '.ads', '.advertisement',
    '.social-share', '.comments', '.comment', '.related', '.newsletter',
    '.cookie', '.popup', '.modal', '[aria-hidden="true"]',
  ].join(',');

  const ARTICLE_SELECTORS = [
    'article',
    '[role="article"]',
    '[itemprop="articleBody"]',
    'main article',
    'main',
    '#article-body',
    '#articleBody',
    '.article-body',
    '.article-content',
    '.article__body',
    '.story-body',
    '.post-content',
    '.entry-content',
    '.content-body',
    '.article-text',
    '.article__content',
    'section[name="articleBody"]',
    '[data-component="text-block"]',
    '.available-content',
    '.paywall',
  ];

  function isWhatsAppWeb() {
    return global.location?.host?.includes('web.whatsapp.com');
  }

  function cleanText(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
  }

  function metaContent(selectors) {
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      const value = el?.getAttribute('content') || el?.content;
      if (value && cleanText(value).length > 0) return cleanText(value);
    }
    return '';
  }

  function findWhatsAppText() {
    const selectors = [
      'div[data-testid="conversation-panel-messages"] span.selectable-text',
      'span.selectable-text',
      'div.copyable-text span',
      'div[role="row"] span.selectable-text',
      'div[data-testid="msg-container"] span.selectable-text',
    ];

    for (const selector of selectors) {
      const items = Array.from(document.querySelectorAll(selector))
        .map((node) => cleanText(node.textContent))
        .filter((text) => text.length > 10);
      if (items.length) return items.slice(-25).join('\n\n');
    }
    return '';
  }

  function findWhatsAppChatTitle() {
    for (const selector of ['header span[title]', 'header div[title]', 'header h1']) {
      const el = document.querySelector(selector);
      const text = cleanText(el?.textContent || el?.getAttribute('title'));
      if (text.length > 0) return text;
    }
    return 'WhatsApp Chat';
  }

  function collectJsonLdNodes(data, bucket = []) {
    if (!data) return bucket;
    if (Array.isArray(data)) {
      data.forEach((item) => collectJsonLdNodes(item, bucket));
      return bucket;
    }
    if (typeof data !== 'object') return bucket;

    bucket.push(data);
    if (data['@graph']) collectJsonLdNodes(data['@graph'], bucket);
    return bucket;
  }

  function isArticleType(typeValue) {
    const types = Array.isArray(typeValue) ? typeValue : [typeValue];
    return types.some((type) => {
      if (typeof type !== 'string') return false;
      const normalized = type.toLowerCase();
      return normalized.includes('article') || normalized.includes('newsarticle') || normalized.includes('blogposting');
    });
  }

  function extractJsonLdArticle() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      try {
        const parsed = JSON.parse(script.textContent || '');
        const nodes = collectJsonLdNodes(parsed);
        for (const node of nodes) {
          if (!isArticleType(node['@type'])) continue;

          const body = cleanText(
            typeof node.articleBody === 'string'
              ? node.articleBody
              : node.description || node.headline || ''
          );

          if (body.length >= 20) {
            return {
              title: cleanText(node.headline || node.name || ''),
              author: formatAuthor(node.author),
              publishedDate: node.datePublished || node.dateCreated || null,
              description: cleanText(node.description || ''),
              siteName: cleanText(node.publisher?.name || node.sourceOrganization?.name || ''),
              extractedText: body,
              extractionMethod: 'json-ld',
            };
          }
        }
      } catch {
        // Ignore malformed JSON-LD blocks.
      }
    }
    return null;
  }

  function formatAuthor(author) {
    if (!author) return null;
    if (typeof author === 'string') return cleanText(author);
    if (Array.isArray(author)) {
      const names = author.map(formatAuthor).filter(Boolean);
      return names.length ? names.join(', ') : null;
    }
    if (typeof author === 'object') return cleanText(author.name || author['@id'] || '');
    return null;
  }

  function cloneWithoutNoise(root) {
    const clone = root.cloneNode(true);
    clone.querySelectorAll(NOISE_SELECTORS).forEach((node) => node.remove());
    return clone;
  }

  function collectBlocks(root) {
    const blocks = [];
    const nodes = root.querySelectorAll('p, h1, h2, h3, li, blockquote, pre');

    nodes.forEach((node) => {
      const text = cleanText(node.textContent);
      if (text.length < 30) return;
      if (/^(share|subscribe|read more|advertisement|cookie|sign up)/i.test(text)) return;
      blocks.push(text);
    });

    if (blocks.length >= 2) return blocks;

    // Sites that render article text in div stacks instead of paragraphs.
    root.querySelectorAll('div').forEach((node) => {
      if (node.children.length > 2) return;
      const text = cleanText(node.textContent);
      if (text.length < 60) return;
      blocks.push(text);
    });

    return blocks;
  }

  function extractFromDomContainers() {
    for (const selector of ARTICLE_SELECTORS) {
      const container = document.querySelector(selector);
      if (!container) continue;

      const cleaned = cloneWithoutNoise(container);
      const blocks = collectBlocks(cleaned);
      if (blocks.length >= 1) {
        return {
          extractedText: blocks.slice(0, 20).join('\n\n'),
          extractionMethod: `dom:${selector}`,
        };
      }
    }
    return null;
  }

  function extractLargestTextBlock() {
    const candidates = Array.from(document.querySelectorAll('article, main, section, div'))
      .filter((node) => {
        const text = cleanText(node.textContent);
        return text.length > 300 && text.length < 30000;
      })
      .sort((a, b) => cleanText(b.textContent).length - cleanText(a.textContent).length);

    for (const candidate of candidates.slice(0, 8)) {
      const cleaned = cloneWithoutNoise(candidate);
      const blocks = collectBlocks(cleaned);
      if (blocks.length >= 2) {
        return {
          extractedText: blocks.slice(0, 18).join('\n\n'),
          extractionMethod: 'heuristic:block',
        };
      }
    }

    return null;
  }

  function extractMetaFallback(title, description) {
    const h1 = cleanText(document.querySelector('h1')?.textContent || '');
    const lead = cleanText(document.querySelector('p')?.textContent || '');
    const parts = [title, h1, description, lead].filter((part, index, list) => {
      if (!part || part.length < 12) return false;
      return list.indexOf(part) === index;
    });

    if (!parts.length) return null;

    return {
      extractedText: parts.join('\n\n'),
      extractionMethod: 'meta-fallback',
    };
  }

  function findPageTitle() {
    if (isWhatsAppWeb()) return findWhatsAppChatTitle();

    return (
      metaContent(['meta[property="og:title"]', 'meta[name="twitter:title"]']) ||
      cleanText(document.querySelector('h1')?.textContent) ||
      cleanText(document.title)
    );
  }

  function findDescription() {
    return metaContent([
      'meta[property="og:description"]',
      'meta[name="description"]',
      'meta[name="twitter:description"]',
    ]);
  }

  function findAuthor() {
    const metaAuthor = metaContent(['meta[name="author"]', 'meta[property="article:author"]']);
    if (metaAuthor) return metaAuthor;

    const relAuthor = cleanText(document.querySelector('[rel="author"]')?.textContent);
    if (relAuthor) return relAuthor;

    const byline = cleanText(document.querySelector('[class*="author"], [class*="byline"], .byline, .author')?.textContent);
    if (byline && byline.length < 120) return byline.replace(/^by\s+/i, '');

    return null;
  }

  function findPublishedDate() {
    return (
      metaContent(['meta[property="article:published_time"]', 'meta[name="pubdate"]', 'meta[name="date"]']) ||
      document.querySelector('time[datetime]')?.getAttribute('datetime') ||
      cleanText(document.querySelector('time')?.textContent) ||
      null
    );
  }

  function findSiteName() {
    return (
      metaContent(['meta[property="og:site_name"]', 'meta[name="application-name"]']) ||
      (isWhatsAppWeb() ? 'WhatsApp Web' : global.location?.hostname || '')
    );
  }

  function findArticleText() {
    if (isWhatsAppWeb()) {
      const whatsappText = findWhatsAppText();
      if (whatsappText) {
        return { extractedText: whatsappText, extractionMethod: 'whatsapp' };
      }
    }

    const jsonLd = extractJsonLdArticle();
    if (jsonLd?.extractedText) return jsonLd;

    const dom = extractFromDomContainers();
    if (dom?.extractedText) return dom;

    const heuristic = extractLargestTextBlock();
    if (heuristic?.extractedText) return heuristic;

    const title = findPageTitle();
    const description = findDescription();
    const fallback = extractMetaFallback(title, description);
    if (fallback?.extractedText) return fallback;

    return { extractedText: '', extractionMethod: 'none' };
  }

  function buildAnalysisText(payload) {
    const segments = [];
    if (payload.title && !payload.extractedText.includes(payload.title)) {
      segments.push(payload.title);
    }
    if (payload.description && payload.description.length > 20 && !payload.extractedText.includes(payload.description)) {
      segments.push(payload.description);
    }
    if (payload.extractedText) segments.push(payload.extractedText);
    return segments.join('\n\n').trim();
  }

  function extractPagePayload() {
    const url = global.location?.href || '';
    const title = findPageTitle();
    const description = findDescription();
    const author = findAuthor();
    const publishedDate = findPublishedDate();
    const siteName = findSiteName();
    const hostname = isWhatsAppWeb() ? 'WhatsApp Web' : global.location?.hostname || '';

    const article = findArticleText();
    const extractedText = article.extractedText || '';

    const payload = {
      title,
      url,
      source: hostname,
      siteName,
      author,
      publishedDate,
      description,
      extractedText,
      analysisText: '',
      wordCount: extractedText ? extractedText.split(/\s+/).filter(Boolean).length : 0,
      extractionMethod: article.extractionMethod || 'none',
    };

    payload.analysisText = buildAnalysisText(payload);
    return payload;
  }

  global.TruthLensExtractor = {
    extractPagePayload,
    buildAnalysisText,
  };
})(typeof window !== 'undefined' ? window : self);
