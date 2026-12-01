'use strict';

const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { parseDocument } = require('htmlparser2');
const { findAll, findOne, textContent } = require('domutils');
const { marked } = require('marked');
const { formatForumStream } = require('../scripts/forum-stream');

const articlePath = path.join(__dirname, '../source/_posts/沉舟·同人-｜论坛体｜李涛一下.md');
const raw = readFileSync(articlePath, 'utf8');
const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
const originalHtml = marked.parse(body, { breaks: true, headerIds: true, mangle: false });
const formattedHtml = formatForumStream(originalHtml);

function paragraphs(html) {
  return findAll(node => node.type === 'tag' && node.name === 'p', parseDocument(html).children);
}

test('stream layout adds floor elements without changing paragraph count or order', () => {
  const original = paragraphs(originalHtml);
  const formatted = paragraphs(formattedHtml);
  assert.equal(formatted.length, original.length);
  assert.deepEqual(
    formatted.map(node => node.attribs['data-forum-floor'] || null),
    original.map(node => node.children[1]?.name === 'br'
      ? node.children[0]?.data.match(/^(\d+)L$/)?.[1] || null
      : null),
  );
  assert.equal(formatted.filter(node => node.attribs['data-forum-floor']).length, 473);
  assert.equal(formatted.filter(node => node.attribs.class?.includes('forum-stream-notice')).length, 2);
});

test('each floor keeps its content and exposes a hook for the original paragraph anchor', () => {
  const original = paragraphs(originalHtml);
  const formatted = paragraphs(formattedHtml);
  for (let index = 0; index < original.length; index += 1) {
    const floorNumber = formatted[index].attribs['data-forum-floor'];
    if (!floorNumber) {
      assert.equal(textContent(formatted[index]), textContent(original[index]));
      continue;
    }

    const label = findOne(node => node.type === 'tag' && node.attribs.class === 'forum-floor-label', formatted[index].children, true);
    const content = findOne(node => node.type === 'tag' && node.attribs.class === 'forum-floor-body', formatted[index].children, true);
    assert.equal(textContent(label), `${floorNumber}L`);
    assert.equal(textContent(content), original[index].children.slice(2).map(child => (
      child.type === 'text' ? child.data : textContent(child)
    )).join(''));
    assert.equal(formatted[index].attribs.id, original[index].attribs.id);
  }
});

test('posts without recognized floor markup are returned unchanged', () => {
  const input = '<p>普通段落</p><p>1 L<br>不完整标记</p>';
  assert.equal(formatForumStream(input), input);
});

for (const filename of readdirSync(path.join(__dirname, '../source/_posts')).filter(name => name.includes('论坛体'))) {
  test(`${filename}: preserves paragraph indexes, ids and body markup`, () => {
    const source = readFileSync(path.join(__dirname, '../source/_posts', filename), 'utf8');
    const html = marked.parse(source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''), { breaks: true, mangle: false });
    const original = paragraphs(html);
    const result = formatForumStream(html);
    const formatted = paragraphs(result);
    assert.equal(formatted.length, original.length);
    original.forEach((paragraph, index) => {
      const updated = formatted[index];
      assert.equal(updated.attribs.id, paragraph.attribs.id);
      const body = findOne(node => node.attribs?.class === 'forum-floor-body', updated.children, true);
      const label = findOne(node => node.attribs?.class === 'forum-floor-label', updated.children, true);
      if (!body) {
        assert.equal(textContent(updated), textContent(paragraph));
        return;
      }
      const breakIndex = paragraph.children.findIndex(child => child.name === 'br');
      const expectedBody = breakIndex >= 0
        ? paragraph.children.slice(breakIndex + 1).map(child => textContent(child)).join('')
        : textContent(paragraph).replace(/^楼主\s+/u, '');
      assert.equal(textContent(body), expectedBody, `paragraph ${index + 1}`);
      assert.ok(label && !textContent(label).includes('👤'));
      // Existing inline comments use this exact paragraph position, not a floor number.
      assert.equal(findAll(node => node.name === 'p', updated.children).length, 0);
    });
    assert.equal(formatForumStream(result), result);
  });
}

test('headers retain names and repeated floor numbers without becoming paragraph ids', () => {
  const html = '<p id="p-7">👤1L name<br>first<br>second <a href="/more">link</a></p><p>1L other<br>third</p><p>👤昵称<br>第四段</p><p>楼主 开场白</p>';
  const result = paragraphs(formatForumStream(html));
  assert.equal(result[0].attribs.id, 'p-7');
  assert.equal(result[1].attribs.id, undefined);
  assert.equal(result[0].attribs['data-forum-floor'], '1');
  assert.equal(result[1].attribs['data-forum-floor'], '1');
  assert.deepEqual(result.map(p => textContent(findOne(n => n.attribs?.class === 'forum-floor-label', p.children, true))), ['1L name', '1L other', '昵称', '楼主']);
  assert.equal(findAll(n => n.name === 'a', result[0].children).length, 1);
  assert.equal(findAll(n => n.name === 'br', result[0].children).length, 1);
});

test('formatting keeps escaped text as text and preserves existing paragraph anchors', () => {
  const html = formatForumStream('<p id="p-42">3L<br>&lt;img src=x&gt; &amp; 中文</p>');
  assert.ok(html.includes('中文'), 'Unicode must stay literal through the HTML compressor');
  const result = paragraphs(html)[0];
  const body = findOne(n => n.attribs?.class === 'forum-floor-body', result.children, true);
  assert.equal(textContent(body), '<img src=x> & 中文');
  assert.equal(findAll(n => n.name === 'img', result.children).length, 0);
  assert.equal(result.attribs.id, 'p-42');
});
