/**
 * Pure, DOM-free Markdown parser producing structured AST blocks and inline tokens.
 * Isolated from DOM APIs so it can be unit-tested directly in Node.js.
 */

const LINE_BREAK_RE = /<br\s*\/?>/gi;
const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`)/g;
const TABLE_SEP_CELL_RE = /^:?-{2,}:?$/;
const HR_RE = /^[-*_]{3,}$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const ORDERED_LIST_RE = /^\d+\.\s+/;

/**
 * Splits a Markdown table row into trimmed cell strings.
 * @param {string} line - Raw table row text.
 * @returns {string[]} Cell texts.
 */
export function parseTableRow(line) {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * Checks whether a line is a valid Markdown table separator row.
 * @param {string} line - Candidate separator line.
 * @returns {boolean} True when valid separator.
 */
export function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length >= 2 && cells.every((cell) => TABLE_SEP_CELL_RE.test(cell));
}

function findNextNonEmptyIndex(lines, startIdx) {
  let idx = startIdx;
  while (idx < lines.length && !lines[idx].trim()) {
    idx += 1;
  }
  return idx;
}

function tryParseTable(lines, headerIdx) {
  const sepIdx = findNextNonEmptyIndex(lines, headerIdx + 1);
  if (sepIdx >= lines.length || !isTableSeparator(lines[sepIdx])) {
    return null;
  }

  const headers = parseTableRow(lines[headerIdx].trim());
  const rows = [];
  let cursor = sepIdx + 1;

  while (cursor < lines.length) {
    const nextIdx = findNextNonEmptyIndex(lines, cursor);
    if (nextIdx >= lines.length || !lines[nextIdx].trim().startsWith('|')) {
      break;
    }
    rows.push(parseTableRow(lines[nextIdx].trim()));
    cursor = nextIdx + 1;
  }

  return {
    block: { type: 'table', headers, rows },
    nextIndex: cursor - 1
  };
}

/**
 * Tokenizes inline markdown (**bold**, *italic*, _italic_, `code`, <br>).
 * @param {string} text - Raw inline string.
 * @returns {Array<{ type: 'text'|'strong'|'em'|'code'|'br', value?: string }>} Inline tokens.
 */
export function tokenizeInline(text) {
  const tokens = [];
  const segments = String(text || '').split(LINE_BREAK_RE);

  segments.forEach((segment, idx) => {
    if (idx > 0) {
      tokens.push({ type: 'br' });
    }

    INLINE_TOKEN_RE.lastIndex = 0;
    let lastIndex = 0;
    let match;

    while ((match = INLINE_TOKEN_RE.exec(segment)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({ type: 'text', value: segment.slice(lastIndex, match.index) });
      }
      const token = match[0];
      if (token.startsWith('**') && token.endsWith('**')) {
        tokens.push({ type: 'strong', value: token.slice(2, -2) });
      } else if (token.startsWith('`') && token.endsWith('`')) {
        tokens.push({ type: 'code', value: token.slice(1, -1) });
      } else {
        tokens.push({ type: 'em', value: token.slice(1, -1) });
      }
      lastIndex = match.index + token.length;
    }

    if (lastIndex < segment.length) {
      tokens.push({ type: 'text', value: segment.slice(lastIndex) });
    }
  });

  return tokens;
}

/**
 * Parses markdown text into block AST nodes.
 * @param {string} markdownText - Raw markdown content.
 * @returns {Array<object>} Parsed block descriptors.
 */
export function parseMarkdownBlocks(markdownText) {
  const lines = String(markdownText || '').split(/\r?\n/);
  const blocks = [];
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      blocks.push(currentList);
      currentList = null;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      flushList();
      continue;
    }

    if (line.startsWith('|')) {
      const tableResult = tryParseTable(lines, i);
      if (tableResult) {
        flushList();
        blocks.push(tableResult.block);
        i = tableResult.nextIndex;
        continue;
      }
    }

    if (HR_RE.test(line)) {
      flushList();
      blocks.push({ type: 'hr' });
      continue;
    }

    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      flushList();
      blocks.push({ type: 'heading', text: headingMatch[2] });
      continue;
    }

    if (line.startsWith('- ') || line.startsWith('* ') || line.startsWith('• ')) {
      if (!currentList || currentList.ordered) {
        flushList();
        currentList = { type: 'list', ordered: false, items: [] };
      }
      currentList.items.push(line.slice(2));
      continue;
    }

    if (ORDERED_LIST_RE.test(line)) {
      if (!currentList || !currentList.ordered) {
        flushList();
        currentList = { type: 'list', ordered: true, items: [] };
      }
      currentList.items.push(line.replace(ORDERED_LIST_RE, ''));
      continue;
    }

    flushList();
    blocks.push({ type: 'paragraph', text: line });
  }

  flushList();
  return blocks;
}
