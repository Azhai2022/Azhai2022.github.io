'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const { manifestSnapshot } = require('../newsletter-cli');

function generate(posts) {
  let generator;
  runInNewContext(readFileSync(require.resolve('../scripts/newsletter-updates'), 'utf8'), {
    hexo: {
      extend: {
        generator: {
          register: (_name, callback) => { generator = callback; },
        },
      },
    },
  });
  const result = generator({ posts: { toArray: () => posts } });
  assert.equal(result.path, 'updates.json');
  return JSON.parse(result.data);
}

const post = {
  title: 'Serial',
  path: '2026/10/01/serial/',
  date: '2026-10-01T00:00:00.000Z',
  update_date: '2026-10-02T00:00:00.000Z',
};

test('the generated manifest includes the optional chapter update content', () => {
  const manifest = generate([{ ...post, update_content: '  更新了（10）  ' }]);
  assert.equal(manifest.posts[0].update_content, '更新了（10）');
  assert.equal(manifest.posts[0].update_date, post.update_date);
});

test('missing or blank update content stays empty', () => {
  for (const update_content of [undefined, null, '', '  ']) {
    assert.equal(generate([{ ...post, update_content }]).posts[0].update_content, '');
  }
});

test('update content is bounded to the same length as the Worker', () => {
  assert.equal(generate([{ ...post, update_content: 'x'.repeat(1100) }]).posts[0].update_content.length, 1000);
});

test('deployment waits for updated content even when the update date matches', () => {
  const previous = generate([{ ...post, update_content: 'Updated chapter 9' }]);
  const next = generate([{ ...post, update_content: 'Updated chapter 10' }]);
  assert.notEqual(manifestSnapshot(previous), manifestSnapshot(next));
});

test('manifest comparison remains compatible with posts that have no update content', () => {
  const legacy = { posts: [{ ...post, url: `/${post.path}` }] };
  assert.equal(manifestSnapshot(legacy), manifestSnapshot(generate([post])));
});
