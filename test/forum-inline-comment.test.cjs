'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const { formatForumStream } = require('../scripts/forum-stream');

const script = readFileSync(path.join(__dirname, '../themes/zhai-candy/source/js/theme/inline-comment.js'), 'utf8');
const articlePath = '/2025/06/26/forum/';

async function waitFor(check) {
  for (let i = 0; i < 80; i += 1) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('DOM did not reach the expected state');
}

function browser(html) {
  const dom = new JSDOM(`<main class="post-content">${html}</main>`, {
    url: `https://gh99.azhai.space${articlePath}`,
    runScripts: 'outside-only',
  });
  const requests = [];
  dom.window.fetch = async url => {
    requests.push(String(url));
    return { ok: true, json: async () => ({ counts: { [articlePath]: { 1: 2, 2: 1 } } }) };
  };
  dom.window.eval(script);
  return { dom, requests, document: dom.window.document };
}

test('buttons follow forum content, retain paragraph indexes, and are repaired without duplication', async t => {
  const { dom, document, requests } = browser(formatForumStream('<p>👤读者ID<br>第一段内容</p><p>1L<br>第二段内容</p>'));
  t.after(() => dom.window.close());
  await waitFor(() => document.querySelector('.inline-comment-btn')?.textContent === '评2');
  const paragraphs = [...document.querySelectorAll('.post-content p')];
  paragraphs.forEach((p, i) => {
    const button = p.querySelector('.inline-comment-btn');
    assert.equal(button.parentElement.className, 'forum-floor-line');
    assert.equal(button.previousElementSibling.className, 'forum-floor-body');
    assert.equal(button.dataset.quote, i ? '第二段内容' : '第一段内容');
    assert.equal(button.dataset.index, String(i + 1));
    assert.equal(button.dataset.anchor, `p-${i + 1}`);
  });
  const movedButton = paragraphs[0].querySelector('.inline-comment-btn');
  paragraphs[0].appendChild(movedButton);
  await waitFor(() => movedButton.parentElement.className === 'forum-floor-line');
  assert.equal(document.querySelectorAll('.inline-comment-btn').length, 2);
  assert.equal(requests.length, 1, 'DOM repairs must not trigger more database requests');
});

test('unlocking an encrypted post loads its existing paragraph counts once', async t => {
  const { dom, document, requests } = browser('<div id="hexo-blog-encrypt"><input type="password"></div>');
  t.after(() => dom.window.close());
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(requests.length, 0);
  document.querySelector('#hexo-blog-encrypt').innerHTML = formatForumStream('<p>👤楼主<br>原来的段落</p><p>👤1L 昵称<br>另一段</p>');
  await waitFor(() => document.querySelector('.inline-comment-btn')?.textContent === '评2');
  assert.equal(document.querySelectorAll('.inline-comment-btn')[1].textContent, '评1');
  assert.equal(document.querySelectorAll('.post-content p')[1].id, 'p-2');
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(requests.length, 1, 'button decoration must not repeat the count request');
});
