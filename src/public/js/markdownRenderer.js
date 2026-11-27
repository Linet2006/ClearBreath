import { parseMarkdownBlocks, tokenizeInline } from './markdownParser.js';

function createNode(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function appendInlineNodes(parent, text) {
  for (const token of tokenizeInline(text)) {
    if (token.type === 'br') {
      parent.appendChild(document.createElement('br'));
    } else if (token.type === 'text') {
      parent.appendChild(document.createTextNode(token.value));
    } else {
      parent.appendChild(createNode(token.type, '', token.value));
    }
  }
}

function buildTableNode(headers, rows) {
  const wrap = createNode('div', 'table-wrap');
  const table = createNode('table', 'md-table');

  const thead = createNode('thead');
  const headRow = createNode('tr');
  for (const cell of headers) {
    const th = createNode('th');
    th.scope = 'col';
    appendInlineNodes(th, cell);
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = createNode('tbody');
  for (const row of rows) {
    const tr = createNode('tr');
    for (const cell of row) {
      const td = createNode('td');
      appendInlineNodes(td, cell);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

/**
 * Renders structured markdown into safe DOM nodes (never using innerHTML).
 * @param {HTMLElement} container - Target DOM element.
 * @param {string} markdownText - Raw markdown text.
 */
export function renderAssistantContent(container, markdownText) {
  const blocks = parseMarkdownBlocks(markdownText);
  const fragment = document.createDocumentFragment();

  for (const block of blocks) {
    if (block.type === 'table') {
      fragment.appendChild(buildTableNode(block.headers, block.rows));
    } else if (block.type === 'hr') {
      fragment.appendChild(createNode('hr'));
    } else if (block.type === 'heading') {
      const h = createNode('h3');
      appendInlineNodes(h, block.text);
      fragment.appendChild(h);
    } else if (block.type === 'list') {
      const listEl = createNode(block.ordered ? 'ol' : 'ul');
      for (const item of block.items) {
        const li = createNode('li');
        appendInlineNodes(li, item);
        listEl.appendChild(li);
      }
      fragment.appendChild(listEl);
    } else {
      const p = createNode('p');
      appendInlineNodes(p, block.text);
      fragment.appendChild(p);
    }
  }

  container.appendChild(fragment);
}
