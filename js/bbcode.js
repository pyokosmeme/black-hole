/**
 * Safe classic BBCode + inline Markdown formatter for the private forum.
 * Escapes all HTML before tokenization; only allows http(s) links.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpUrl(raw) {
  const decoded = String(raw || '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
  if (!/^https?:\/\/[^\s<>"']+$/i.test(decoded)) return null;
  try {
    const parsed = new URL(decoded);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return escapeHtml(parsed.toString());
  } catch {
    return null;
  }
}

export function sanitizeForumMediaPath(raw) {
  let decoded = String(raw || '').replace(/&amp;/g, '&').trim();
  const originMatch = decoded.match(/^https:\/\/(?:forums\.)?lastnpcalex\.agency(\/api\/forum\/media\/[a-z0-9]{8,40})$/i);
  if (originMatch) decoded = originMatch[1];
  const m = decoded.match(/^(\/api\/forum\/media\/[a-z0-9]{8,40})$/i);
  return m ? escapeHtml(m[1]) : null;
}

function parseMediaAttrs(sep, rawAttr) {
  if (!rawAttr) return { label: '', alt: '' };
  const normalized = String(rawAttr).replace(/\s+/g, ' ').trim();
  if (!normalized) return { label: '', alt: '' };
  const altPattern = sep === '='
    ? /^(?:([\s\S]*?)\s+)?alt=(?:&quot;([\s\S]*?)&quot;|&#39;([\s\S]*?)&#39;|([\s\S]+))$/i
    : /^alt=(?:&quot;([\s\S]*?)&quot;|&#39;([\s\S]*?)&#39;|([\s\S]+))$/i;
  const m = normalized.match(altPattern);
  if (m) {
    const label = sep === '=' ? (m[1] || '').trim().slice(0, 80) : '';
    const rawAlt = sep === '=' ? (m[2] ?? m[3] ?? m[4] ?? '') : (m[1] ?? m[2] ?? m[3] ?? '');
    return { label, alt: String(rawAlt).trim().slice(0, 1200) };
  }
  return { label: normalized.slice(0, 80), alt: '' };
}

function buildMediaFigureHtml(tag, sep, rawAttr, rawPath) {
  const safePath = sanitizeForumMediaPath(rawPath);
  if (!safePath) return null;
  const { label: cleanLabel, alt: cleanAlt } = parseMediaAttrs(sep, rawAttr);
  const altPanel = cleanAlt
    ? `<details class="forum-media-alt"><summary class="forum-media-alt-badge" aria-label="Show alt text description">ALT</summary><div class="forum-media-alt-text">${cleanAlt}</div></details>`
    : '';
  const captionText = cleanLabel ? `<span class="forum-media-filename">${cleanLabel}</span>` : '';
  const footer = (captionText || altPanel) ? `<figcaption class="forum-media-caption">${captionText}${altPanel}</figcaption>` : '';
  if (tag === 'img') {
    const imgAlt = cleanAlt || cleanLabel || 'Forum attachment';
    return `<figure class="forum-media-card forum-media-card--image"><a class="forum-media-link" href="${safePath}" target="_blank" rel="noopener noreferrer"><img class="forum-media-img" src="${safePath}" alt="${imgAlt}" loading="lazy"></a>${footer}</figure>`;
  }
  if (tag === 'audio') {
    const audioAria = cleanAlt ? ` aria-label="${cleanAlt}"` : '';
    return `<figure class="forum-media-card forum-media-card--audio"><audio class="forum-media-audio" controls preload="metadata" src="${safePath}"${audioAria}></audio>${footer}</figure>`;
  }
  const videoAria = cleanAlt ? ` aria-label="${cleanAlt}"` : '';
  return `<figure class="forum-media-card forum-media-card--video"><video class="forum-media-video" controls playsinline preload="metadata" src="${safePath}"${videoAria}></video>${footer}</figure>`;
}

/**
 * Render classic BBCode ([b], [i], [u], [s], [quote], [code], [url], [video], [img], [audio], [spoiler], [nsfw], [list], [hr])
 * and light Markdown (**bold**, *italic*, `code`, ||spoiler||) into sanitized HTML.
 */
export function renderForumMarkup(rawInput, options = {}) {
  if (!rawInput) return '';
  const rawMode = options?.nsfwMode;
  const nsfwMode = rawMode === 'hide' || rawMode === 'show' ? rawMode : 'warn';
  const codeBlocks = [];
  let text = String(rawInput).replace(/\r\n/g, '\n');

  // 1. Extract [code]...[/code] and fenced ```...``` blocks BEFORE escaping/formatting inside them
  text = text.replace(/\[code(?:=([^\]]{1,24}))?\]([\s\S]*?)\[\/code\]/gi, (_, lang, code) => {
    const idx = codeBlocks.length;
    const safeLang = lang ? `<div class="forum-code-lang">${escapeHtml(lang.trim())}</div>` : '';
    codeBlocks.push(`<div class="forum-code-wrap">${safeLang}<pre class="forum-code"><code>${escapeHtml(code.replace(/^\n+|\n+$/g, ''))}</code></pre></div>`);
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });
  text = text.replace(/```([a-z0-9_+-]{0,20})\n([\s\S]*?)```/gi, (_, lang, code) => {
    const idx = codeBlocks.length;
    const safeLang = lang ? `<div class="forum-code-lang">${escapeHtml(lang.trim())}</div>` : '';
    codeBlocks.push(`<div class="forum-code-wrap">${safeLang}<pre class="forum-code"><code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre></div>`);
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });

  // 2. Escape all remaining HTML
  let html = escapeHtml(text);

  // 3. Inline `code` spans (protected from other formatting)
  const inlineCodes = [];
  html = html.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = inlineCodes.length;
    inlineCodes.push(`<code class="forum-inline-code">${code}</code>`);
    return `\u0000INLINECODE_${idx}\u0000`;
  });

  // 4. Nested [quote] / [quote=author] blocks (bounded 5 passes for nested quotes)
  for (let pass = 0; pass < 5; pass++) {
    const next = html
      .replace(/\[quote=([^\]]{1,80})\]([\s\S]*?)\[\/quote\]/gi, (_, who, inner) =>
        `<blockquote class="forum-quote"><cite class="forum-quote-author">${who.replace(/^&quot;|&quot;$/g, '').trim()} wrote:</cite><div class="forum-quote-body">${inner.trim()}</div></blockquote>`,
      )
      .replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, (_, inner) =>
        `<blockquote class="forum-quote"><div class="forum-quote-body">${inner.trim()}</div></blockquote>`,
      );
    if (next === html) break;
    html = next;
  }

  // 5. [spoiler] and [nsfw] blocks
  html = html.replace(/\[spoiler(?:=([^\]]{1,60}))?\]([\s\S]*?)\[\/spoiler\]/gi, (_, label, inner) => {
    const title = label ? label.trim() : 'Spoiler: click to reveal';
    return `<details class="forum-spoiler"><summary>${title}</summary><div class="forum-spoiler-body">${inner.trim()}</div></details>`;
  });

  html = html.replace(/\[nsfw(?:=([^\]]{1,60}))?\]([\s\S]*?)\[\/nsfw\]/gi, (_, label, inner) => {
    if (nsfwMode === 'hide') {
      return '<div class="forum-nsfw-block forum-nsfw-block--hidden" data-nsfw-hidden="true"><span class="forum-tag forum-tag--nsfw">18+ NSFW</span> <span>NSFW content hidden by your profile filter.</span></div>';
    }
    const title = label ? label.trim() : '18+ content: click to reveal';
    const openAttr = nsfwMode === 'show' ? ' open' : '';
    return `<details class="forum-nsfw-block"${openAttr}><summary><span class="forum-tag forum-tag--nsfw">18+ NSFW</span> ${title}</summary><div class="forum-nsfw-body">${inner.trim()}</div></details>`;
  });

  // 6. [list] blocks
  html = html.replace(/\[list\]([\s\S]*?)\[\/list\]/gi, (_, inner) => {
    const items = inner
      .split(/\[\*\]/i)
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => `<li>${s}</li>`)
      .join('');
    return items ? `<ul class="forum-list">${items}</ul>` : '';
  });

  // 7. [hr]
  html = html.replace(/\[hr\]/gi, '<hr class="forum-hr">');

  // 8. [url=...]label[/url] and [url]...[/url]
  html = html.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, (_, rawUrl, label) => {
    const safe = sanitizeHttpUrl(rawUrl);
    if (!safe) return label;
    return `<a class="forum-ext-link" href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  html = html.replace(/\[url\]([\s\S]*?)\[\/url\]/gi, (_, rawUrl) => {
    const safe = sanitizeHttpUrl(rawUrl);
    if (!safe) return rawUrl;
    return `<a class="forum-ext-link" href="${safe}" target="_blank" rel="noopener noreferrer">${safe}</a>`;
  });

  // 8b. Private forum media tags ([video], [img], [audio] strictly scoped to /api/forum/media/:id)
  const mediaBlocks = [];
  html = html.replace(/\[(video|img|audio)(?:(=|\s+)([^\]]{1,1200}))?\]([\s\S]*?)\[\/\1\]/gi, (full, tag, sep, attr, innerUrl) => {
    const figureHtml = buildMediaFigureHtml(tag.toLowerCase(), sep || '', attr || '', innerUrl);
    if (!figureHtml) return full;
    const idx = mediaBlocks.length;
    mediaBlocks.push(figureHtml);
    return `\u0000MEDIABLOCK_${idx}\u0000`;
  });

  // 9. Basic BBCode & Markdown inline styles
  html = html
    .replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<strong>$1</strong>')
    .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<em>$1</em>')
    .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<span class="forum-underline">$1</span>')
    .replace(/\[s\]([\s\S]*?)\[\/s\]/gi, '<del>$1</del>')
    .replace(/\|\|([^\n|]+?)\|\|/g, '<span class="forum-inline-spoiler" tabindex="0" role="button" aria-expanded="false" title="Click to reveal spoiler">$1</span>')
    .replace(/\*\*([^\n*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(>])\*([^*\n]+)\*(?=[\s.,!?)<]|$)/g, '$1<em>$2</em>');

  // Restore media figures before paragraph wrapping so <figure> tags stay outside <p>
  html = html.replace(/\u0000MEDIABLOCK_(\d+)\u0000/g, (_, idx) => mediaBlocks[Number(idx)] || '');

  // 10. Line breaks -> paragraphs outside block tags
  html = html
    .replace(/\n{2,}/g, '</p><p>')
    .replace(/\n/g, '<br>');
  html = `<p>${html}</p>`
    .replace(/<p>\s*<\/p>/g, '')
    .replace(/<p>(\s*(?:<blockquote|<div class="forum-code-wrap"|<details class="forum-spoiler"|<details class="forum-nsfw-block"|<div class="forum-nsfw-block|<figure class="forum-media-card|<ul class="forum-list"|<hr))/gi, '$1')
    .replace(/(<\/blockquote>|<\/div>|<\/details>|<\/figure>|<\/ul>|<hr class="forum-hr">)\s*<\/p>/gi, '$1');

  // 11. Restore protected inline code & code blocks
  html = html.replace(/\u0000INLINECODE_(\d+)\u0000/g, (_, idx) => inlineCodes[Number(idx)] || '');
  html = html.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_, idx) => codeBlocks[Number(idx)] || '');

  return html;
}
