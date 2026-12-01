'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const Database = require('warehouse');
const pug = require('pug');
const yaml = require('js-yaml');
const generateIndex = require('hexo-generator-index/lib/generator');

const source = readFileSync(path.join(__dirname, '../scripts/index-order.js'), 'utf8');
const config = yaml.load(readFileSync(path.join(__dirname, '../_config.yml'), 'utf8'));

async function site(posts, perPage = 10) {
  const database = new Database();
  const model = database.model('Post', { title: String, date: Date });
  const helpers = new Map();
  const filters = new Map();
  await model.insert(posts);
  runInNewContext(source, {
    hexo: {
      model: name => { assert.equal(name, 'Post'); return model; },
      extend: {
        helper: { register: (name, callback) => helpers.set(name, callback) },
        filter: { register: (name, callback) => filters.set(name, callback) },
      },
    },
  });
  return {
    model,
    navigation(post) {
      return helpers.get('homepage_post_navigation').call({
        site: { posts: model.find({}) }, config,
      }, post);
    },
    generate() {
      filters.get('before_generate')();
      return generateIndex.call({
        config: {
          ...config,
          index_generator: { ...config.index_generator, per_page: perPage },
        },
      }, { posts: model.find({}) });
    },
  };
}

function titles(pages) {
  return pages.flatMap(page => page.data.posts.map(post => post.title));
}

test('an old article updated recently moves to page one before pagination', async () => {
  const posts = Array.from({ length: 15 }, (_, index) => ({
    title: `Post ${index + 1}`,
    date: new Date(Date.UTC(2026, 9, index + 1)),
  }));
  posts.push({ title: 'Old serial', date: '2024-01-01', update_date: '2026-11-13' });
  posts.push({ title: 'Automatically updated serial', date: '2023-01-01', updated: '2026-11-12' });
  const fixture = await site(posts);
  const pages = fixture.generate();
  assert.equal(pages.length, 2);
  assert.equal(pages[0].data.posts.first().title, 'Old serial');
  assert.equal(pages[0].data.posts.length, 10);
  assert.equal(pages[1].data.posts.length, 7);
  assert.deepEqual(titles(pages), [
    'Old serial', ...posts.slice(0, 15).reverse().map(post => post.title), 'Automatically updated serial',
  ]);
});

test('manual updates or publication determine order; automatic updates are ignored and pins stay first', async () => {
  const fixture = await site([
    { title: 'Earlier publication', date: '2024-01-01', update_date: '2026-10-05', updated: '2030-01-01' },
    { title: 'Later publication', date: '2025-01-01', update_date: '2026-10-05', updated: '2026-01-01' },
    { title: 'New article', date: '2026-10-06' },
    { title: 'No manual update', date: '2026-10-04', updated: new Date('2030-01-01') },
    { title: 'Empty manual update', date: '2026-10-03', update_date: '', updated: '2026-10-08' },
    { title: 'Invalid manual update', date: '2026-10-02', update_date: 'invalid', updated: '2026-10-07' },
    { title: 'Invalid automatic update', date: '2026-10-01', updated: 'invalid' },
    { title: 'Pinned', date: '2022-01-01', sticky: 1 },
    { title: 'First pin', date: '2021-01-01', sticky: 2 },
  ]);
  assert.deepEqual(titles(fixture.generate()), [
    'First pin', 'Pinned', 'New article', 'Later publication', 'Earlier publication',
    'No manual update', 'Empty manual update', 'Invalid manual update', 'Invalid automatic update',
  ]);
});

test('an October manual update precedes a September publication with a December automatic update', async () => {
  const fixture = await site([
    { title: 'January article', date: '2026-01-01', update_date: '2026-10-26' },
    { title: 'September article', date: '2026-09-10', updated: '2026-12-01' },
  ]);
  assert.deepEqual(titles(fixture.generate()), ['January article', 'September article']);
});

test('manual update changes recalculate navigation while automatic update changes leave order unchanged', async () => {
  const fixture = await site([
    { title: 'Serial', date: '2024-01-01', update_date: '2026-10-01', updated: '2026-12-01' },
    { title: 'New article', date: '2026-11-01' },
  ]);
  assert.deepEqual(titles(fixture.generate()), ['New article', 'Serial']);
  const serial = fixture.model.findOne({ title: 'Serial' });
  assert.equal(fixture.navigation(serial).prev.title, 'New article');
  await fixture.model.updateById(serial._id, { update_date: '2026-11-13' });
  assert.deepEqual(titles(fixture.generate()), ['Serial', 'New article']);
  assert.equal(fixture.navigation(serial).next.title, 'New article');
  assert.equal(fixture.navigation(serial).prev, undefined);
  await fixture.model.updateById(serial._id, { update_date: '' });
  assert.deepEqual(titles(fixture.generate()), ['New article', 'Serial']);
  await fixture.model.updateById(serial._id, { updated: '2030-01-01' });
  assert.deepEqual(titles(fixture.generate()), ['New article', 'Serial']);
  assert.equal(fixture.navigation(serial).prev.title, 'New article');
  assert.equal(fixture.navigation(serial).next, undefined);
});

test('both themes link to adjacent articles in the full homepage order across pagination', async () => {
  const fixture = await site([
    { title: 'Pinned', path: 'pinned/', date: '2022-01-01', sticky: 1 },
    { title: 'Manual update', path: 'manual/', date: '2024-01-01', update_date: '2026-11-13', updated: '2030-01-01' },
    { title: 'Automatic update', path: 'automatic/', date: '2023-01-01', updated: '2026-11-12' },
    { title: 'Later publication', path: 'later/', date: '2026-10-02', update_date: '2026-11-11' },
    { title: 'Earlier publication', path: 'earlier/', date: '2026-10-01', update_date: '2026-11-11' },
    { title: 'No update', path: 'published/', date: '2026-10-03' },
  ], 2);
  const pages = fixture.generate();
  const posts = pages.flatMap(page => page.data.posts.toArray());
  assert.equal(pages.length, 3);
  assert.deepEqual(posts.map(post => post.title), [
    'Pinned', 'Manual update', 'Later publication', 'Earlier publication', 'No update', 'Automatic update',
  ]);

  for (const theme of ['zhai-candy', 'zhai-tropical']) {
    const render = pug.compileFile(path.join(__dirname, `../themes/${theme}/layout/_partial/article.pug`));
    posts.forEach((post, index) => {
      const navigation = fixture.navigation(post);
      assert.equal(navigation.prev?._id, posts[index - 1]?._id);
      assert.equal(navigation.next?._id, posts[index + 1]?._id);
      const html = render({
        post: {
          _id: post._id, title: post.title, path: post.path, content: '',
          prev: { path: 'default-prev/' }, next: { path: 'default-next/' },
        },
        theme: { post_prev_next: true, page_view: {}, text_indent: {}, reward: {} },
        homepage_post_navigation: candidate => fixture.navigation(candidate),
        url_for: value => `/${value}`,
        partial: () => '',
        __: value => value,
      });
      for (const direction of ['prev', 'next']) {
        const section = html.match(new RegExp(`<div class="post-${direction}">(.*?)</div>`))[1];
        const target = navigation[direction];
        if (target) assert.ok(section.includes(`href="/${target.path}"`));
        else assert.doesNotMatch(section, /<a\b/);
      }
      assert.doesNotMatch(html, /default-prev|default-next/);
    });
  }
});
