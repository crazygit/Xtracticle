import assert from 'node:assert/strict';
import test from 'node:test';
import { runnerImport } from 'vite';

const { module: { buildDoc } } = await runnerImport('./src/shared/convert.ts');
const { module: { DEFAULT_LABELS } } = await runnerImport('./src/shared/doc.ts');

const text = (text, type = 'unstyled') => ({ type, text });
const atomic = key => ({ type: 'atomic', text: ' ', entityRanges: [{ key, offset: 0, length: 1 }] });
const markdown = markdown => ({ type: 'MARKDOWN', data: { markdown } });
function article(blocks, entityMap, media_entities = []) {
  const article = { title: 'Example', content: { blocks, entityMap }, media_entities };
  return buildDoc([{ id: '12345', author: { name: 'Example', screen_name: 'example' }, article }], DEFAULT_LABELS, 'en-US');
}

test('preserves fenced code, a prompt and a table at their original positions', () => {
  const code = '```js\nif (ok) {\n  log("π");\n\n  return;\n}\n```';
  const prompt = '```plaintext\nFirst line.\n\n  Indented line.\n```';
  const table = '| A | B |\n| --- | --- |\n| one |  |';
  const doc = article(
    [text('Before'), atomic(0), atomic(8), text('Between'), atomic(3), text('After')],
    [{ key: '3', value: markdown(table) }, { key: '0', value: markdown(code) }, { key: '8', value: markdown(prompt) }],
  );
  const body = ['Before', code, prompt, 'Between', table, 'After'].join('\n\n');
  assert.equal(doc.bodyMd, body);
  for (const output of [doc.md, doc.txt]) assert.ok(output.endsWith('\n\n' + body + '\n'));
});

test('supports dictionary keys, legacy code, adjacent media and dividers', () => {
  const image = 'https://example.org/chart.png';
  const embedded = '```\n  keep indentation\n```';
  const doc = article(
    [text('first', 'code-block'), text('  second', 'code-block'), atomic('a'), atomic(2), atomic(3), text('Done')],
    { a: markdown(embedded), 2: { type: 'MEDIA', data: { mediaItems: [{ mediaId: '42' }] } }, 3: { type: 'DIVIDER' } },
    [{ media_id: '42', media_info: { original_img_url: image } }],
  );
  assert.deepEqual(doc.images, [image]);
  assert.equal(doc.bodyMd, ['```\nfirst\n  second\n```', embedded, '![](' + image + ')', '---', 'Done'].join('\n\n'));
  assert.ok(doc.txt.includes('first\n  second\n\n' + embedded));
});

test('marks missing, malformed and unknown embeds without hiding the surrounding text', () => {
  const warning = '⚠ Content unavailable here. Check the original post.';
  for (const entity of [undefined, markdown('  '), markdown(5), { type: 'UNKNOWN' }, { type: 'MEDIA', data: {} }]) {
    const doc = article([text('Before'), atomic(0), text('After')], [null, { key: '0', value: entity }]);
    for (const output of [doc.md, doc.txt]) assert.ok(output.endsWith(`Before\n\n${warning}\n\nAfter\n`));
  }
  assert.equal(article([{ ...atomic(0), entityRanges: [null] }], {}).bodyMd, warning);
});

test('keeps available images and flags a missing media reference in place', () => {
  const image = 'https://example.org/photo.jpg';
  const doc = article(
    [atomic(0), text('After')],
    { 0: { type: 'MEDIA', data: { mediaItems: [{ mediaId: '42' }, { mediaId: '43' }] } } },
    [{ media_id: '42', media_info: { original_img_url: image } }],
  );
  assert.deepEqual(doc.images, [image]);
  assert.equal(doc.bodyMd, `![](${image})\n\n⚠ ${DEFAULT_LABELS.unavailableBlock}\n\nAfter`);
});

test('nests Markdown correctly when a link and emphasis share an edge', () => {
  const url = 'https://example.org/';
  const line = (offset, length) => ({
    ...text('🌱 Green leaf'),
    inlineStyleRanges: [{ offset: 3, length: 10, style: 'Bold' }],
    entityRanges: [{ key: 0, offset, length }],
  });
  const doc = article([line(3, 5), line(9, 4), line(3, 10)], { 0: { type: 'LINK', data: { url } } });
  assert.equal(doc.bodyMd, [
    `🌱 **[Green](${url}) leaf**`,
    `🌱 **Green [leaf](${url})**`,
    `🌱 [**Green leaf**](${url})`,
  ].join('\n\n'));
});
