import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isTableSeparator,
  parseMarkdownBlocks,
  parseTableRow,
  tokenizeInline
} from '../src/public/js/markdownParser.js';

test('parseTableRow and isTableSeparator validate table structures with trailing pipes', () => {
  assert.deepEqual(parseTableRow('| Step | Impact |'), ['Step', 'Impact']);
  assert.equal(isTableSeparator('|---|---|'), true);
  assert.equal(isTableSeparator('|:---|---:|'), true);
  assert.equal(isTableSeparator('| just text |'), false);
});

test('parseMarkdownBlocks parses tables separated by blank lines, headings, lists, and rules', () => {
  const md = [
    '### Indoor Protection',
    '',
    '| Action | Savings |',
    '',
    '|---|---|',
    '',
    '| HEPA | −38% |',
    '',
    '- Seal door drafts',
    '* Wet-mop floors',
    '1. First check AQI',
    '2. Run purifier',
    '---',
    'Summary paragraph'
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'table');
  assert.deepEqual(blocks[1].headers, ['Action', 'Savings']);
  assert.deepEqual(blocks[1].rows, [['HEPA', '−38%']]);
  assert.deepEqual(blocks[2], { type: 'list', ordered: false, items: ['Seal door drafts', 'Wet-mop floors'] });
  assert.deepEqual(blocks[3], { type: 'list', ordered: true, items: ['First check AQI', 'Run purifier'] });
  assert.equal(blocks[4].type, 'hr');
  assert.deepEqual(blocks[5], { type: 'paragraph', text: 'Summary paragraph' });
});

test('tokenizeInline extracts bold, italic, code, and br breaks safely as plain values', () => {
  const tokens = tokenizeInline('**Bold** and *em* and _sub_ and `code`<br>Next <script>alert(1)</script>');
  assert.ok(tokens.some((t) => t.type === 'strong' && t.value === 'Bold'));
  assert.ok(tokens.some((t) => t.type === 'em' && t.value === 'em'));
  assert.ok(tokens.some((t) => t.type === 'em' && t.value === 'sub'));
  assert.ok(tokens.some((t) => t.type === 'code' && t.value === 'code'));
  assert.ok(tokens.some((t) => t.type === 'br'));
  assert.ok(tokens.some((t) => t.type === 'text' && t.value.includes('<script>alert(1)</script>')));
});
