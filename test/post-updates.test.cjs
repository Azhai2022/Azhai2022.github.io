'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const pug = require('pug');

const source = readFileSync(path.join(__dirname, '../themes/meow/source/js/theme/post-updates.js'), 'utf8');
const renderIndex = pug.compileFile(path.join(__dirname, '../themes/meow/layout/_partial/article-index.pug'));
const renderHomepage = pug.compileFile(path.join(__dirname, '../themes/meow/layout/index.pug'));
const renderArticle = pug.compileFile(path.join(__dirname, '../themes/meow/layout/_partial/article.pug'));
const KEY = 'zhai_read_updates_v1';
const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-10-26T12:00:00Z');

function entry(url, version, { published = 0, sticky = 0 } = {}) {
  const badge = version !== null && !sticky ? { hidden: true } : null;
  return {
    dataset: {
      postPath: url,
      updateVersion: version === null ? undefined : String(version),
      publishVersion: String(published),
      stickyPriority: String(sticky),
    },
    badge,
    querySelector: () => badge,
  };
}

function run({ posts = [], article = null, saved = null, blockedStorage = false, locked = false, loading = false } = {}) {
  const events = {};
  const timers = new Map();
  let now = NOW;
  let stored = saved;
  let writes = 0;
  let moves = 0;
  const list = {
    children: [...posts],
    insertBefore(post, reference) {
      this.children.splice(this.children.indexOf(post), 1);
      const index = reference ? this.children.indexOf(reference) : this.children.length;
      this.children.splice(index, 0, post);
      moves += 1;
    },
  };
  const document = {
    readyState: loading ? 'loading' : 'complete',
    visibilityState: 'visible',
    querySelector: selector => selector === '.index-posts' ? list : selector.startsWith('article.post') ? article : (locked ? {} : null),
    querySelectorAll: () => list.children,
    addEventListener: (name, callback) => { events[name] = callback; },
  };
  const window = {
    location: { href: 'https://gh99.azhai.space/' },
    addEventListener: (name, callback) => { events[name] = callback; },
    clearTimeout: id => timers.delete(id),
    setTimeout: (callback, delay) => {
      const id = Symbol();
      timers.set(id, { callback, delay });
      return id;
    },
  };
  runInNewContext(source, {
    document,
    window,
    URL,
    Date: { now: () => now },
    localStorage: {
      getItem: key => {
        assert.equal(key, KEY);
        if (blockedStorage) throw new Error('Storage disabled');
        return stored;
      },
      setItem: (key, value) => {
        assert.equal(key, KEY);
        if (blockedStorage) throw new Error('Storage disabled');
        stored = value;
        writes += 1;
      },
    },
  });
  return {
    events,
    timers,
    document,
    order: () => list.children.map(post => post.dataset.postPath),
    moves: () => moves,
    stored: () => stored,
    writes: () => writes,
    setSaved: value => { stored = value; },
    unlock: () => { locked = false; },
    advance: value => { now += value; },
  };
}

test('the rendered list leaves time decisions to the browser and uses each post update date', () => {
  for (const update_date of ['2020-01-01T00:00:00Z', '2030-01-01T00:00:00Z']) {
    const html = renderIndex({
      post: { title: 'Article', path: 'article/', update_date },
      page: { update_date: '2040-01-01T00:00:00Z' },
      theme: { excerpt_simplify: false },
      url_for: value => `/${value}`,
      partial: () => '',
      __: value => value,
    });
    assert.match(html, new RegExp(`data-update-version="${Date.parse(update_date)}"`));
    assert.match(html, /class="post-updated" hidden/);
    assert.match(html, /data-post-path="\/article\/"/);
  }
});

test('homepage HTML preserves the order selected before pagination', () => {
  const posts = [
    { title: 'Pinned', date: NOW - 200 * HOUR, sticky: 1 },
    { title: 'Old update', date: NOW - 100 * HOUR, update_date: NOW - HOUR },
    { title: 'New post', date: NOW - 2 * HOUR },
  ];
  const html = renderHomepage({
    page: { posts: { toArray: () => posts } },
    partial: (name, data) => name.includes('article-index') ? `<article>${data.post.title}</article>` : '',
  });
  assert.equal(html, '<div class="index-posts"><article>Pinned</article><article>Old update</article><article>New post</article></div><div class="pagination"></div>');
});

test('posts without valid manual update dates and sticky posts have no update badge', () => {
  for (const fields of [{}, { update_date: '' }, { update_date: 'invalid' }, { sticky: 1, update_date: '2026-10-26' }]) {
    const html = renderIndex({
      post: { title: 'Article', path: 'article/', ...fields },
      theme: { excerpt_simplify: false },
      url_for: value => `/${value}`,
      partial: () => '',
      markdown: value => value,
      __: value => value,
    });
    assert.doesNotMatch(html, /class="post-updated"/);
  }
});

test('the article carries the same path and version as its homepage entry', () => {
  const html = renderArticle({
    post: { title: 'Article', path: 'article/', update_date: '2026-10-26T00:00:00Z', content: '' },
    theme: { page_view: {}, text_indent: {}, reward: {} },
    url_for: value => `/${value}`,
    partial: () => '',
  });
  assert.match(html, /data-post-path="\/article\/"/);
  assert.match(html, new RegExp(`data-update-version="${Date.parse('2026-10-26T00:00:00Z')}"`));
});

test('the article keeps dates and tags in the first row and update content in the second', () => {
  const html = renderArticle({
    post: { title: 'Article', path: 'article/', update_date: '2026-10-26T00:00:00Z', update_content: '（10）', content: '' },
    theme: { page_view: {}, text_indent: {}, reward: {} },
    url_for: value => `/${value}`,
    partial: (name) => name.includes('date') ? '<div class="post-date"></div>' : name.includes('post-tags') ? '<div class="post-tags"></div>' : name.includes('post-categories') ? '<div class="post-categories"></div>' : '',
  });
  assert.match(html, /class="post-info-first-line has-update-content"/);
  assert.match(html, /class="post-info-date-row"[\s\S]*class="post-date"[\s\S]*class="post-categories"[\s\S]*class="post-tags"/);
  assert.match(html, /class="post-info-update-row"[\s\S]*class="post-update-content"/);
  const updateRow = html.match(/<div class="post-info-update-row">([\s\S]*?)<\/div>/)?.[1] || '';
  assert.doesNotMatch(updateRow, /post-categories|post-tags/);
});

test('unread updates are visible for 72 hours, not for future or expired versions', () => {
  const posts = [entry('/recent/', NOW - 71 * HOUR), entry('/expired/', NOW - 72 * HOUR), entry('/future/', NOW + HOUR)];
  run({ posts });
  assert.deepEqual(posts.map(post => post.badge.hidden), [false, true, true]);
});

test('a badge expires while the homepage stays open without a new build', () => {
  const post = entry('/article/', NOW - 72 * HOUR + 500);
  const harness = run({ posts: [post] });
  assert.equal(post.badge.hidden, false);
  const timer = [...harness.timers.values()][0];
  assert.equal(timer.delay, 500);
  harness.advance(500);
  timer.callback();
  assert.equal(post.badge.hidden, true);
});

test('badge initialization preserves generated order for read and expired updates', () => {
  const posts = [
    entry('/expired/', NOW - 73 * HOUR, { published: NOW - 100 * HOUR }),
    entry('/unread/', NOW - HOUR, { published: NOW - 200 * HOUR }),
    entry('/read/', NOW - 500, { published: NOW - 90 * HOUR }),
    entry('/new/', null, { published: NOW }),
    entry('/future/', NOW + HOUR, { published: NOW - 110 * HOUR }),
    entry('/pinned/', NOW - HOUR, { published: NOW - 300 * HOUR, sticky: 1 }),
    entry('/first-pin/', null, { published: NOW - 400 * HOUR, sticky: 2 }),
  ];
  const harness = run({ posts, saved: JSON.stringify({ '/read': NOW - 500 }) });
  assert.deepEqual(harness.order(), posts.map(post => post.dataset.postPath));
  assert.equal(harness.moves(), 0);
  assert.equal(posts[1].badge.hidden, false);
  assert.equal(posts[2].badge.hidden, true);
});

test('expiration hides the badge without changing article order', () => {
  const older = entry('/older/', NOW - 72 * HOUR + 500, { published: NOW - 200 * HOUR });
  const newer = entry('/newer/', null, { published: NOW - 80 * HOUR });
  const harness = run({ posts: [older, newer] });
  assert.deepEqual(harness.order(), ['/older/', '/newer/']);
  const timer = [...harness.timers.values()][0];
  harness.advance(500);
  timer.callback();
  assert.equal(older.badge.hidden, true);
  assert.deepEqual(harness.order(), ['/older/', '/newer/']);
  const moves = harness.moves();
  harness.events.pageshow();
  assert.equal(harness.moves(), moves);
});

test('reading an updated post hides its badge without reordering on back navigation or across tabs', () => {
  const updated = entry('/updated/', NOW - HOUR, { published: NOW - 200 * HOUR });
  const recent = entry('/recent/', null, { published: NOW - 2 * HOUR });
  const harness = run({ posts: [updated, recent] });
  assert.deepEqual(harness.order(), ['/updated/', '/recent/']);
  harness.setSaved(JSON.stringify({ '/updated': NOW - HOUR }));
  harness.events.pageshow();
  assert.equal(updated.badge.hidden, true);
  assert.deepEqual(harness.order(), ['/updated/', '/recent/']);
  harness.setSaved(null);
  harness.events.storage({ key: KEY });
  assert.deepEqual(harness.order(), ['/updated/', '/recent/']);
  harness.setSaved(JSON.stringify({ '/updated': NOW - HOUR }));
  harness.events.storage({ key: KEY });
  assert.deepEqual(harness.order(), ['/updated/', '/recent/']);
  assert.equal(harness.moves(), 0);
});

test('a future version becomes visible when its update time is reached', () => {
  const post = entry('/article/', NOW + 500);
  const harness = run({ posts: [post] });
  assert.equal(post.badge.hidden, true);
  harness.advance(500);
  [...harness.timers.values()][0].callback();
  assert.equal(post.badge.hidden, false);
});

test('opening an article records its exact version and hides only that update', () => {
  const version = NOW - HOUR;
  const article = entry('/article/index.html', version);
  const articlePage = run({ article });
  assert.deepEqual(JSON.parse(articlePage.stored()), { '/article': version });
  const posts = [entry('/article/', version), entry('/other/', version)];
  run({ posts, saved: articlePage.stored() });
  assert.deepEqual(posts.map(post => post.badge.hidden), [true, false]);
  const newVersion = entry('/article/', NOW);
  run({ posts: [newVersion], saved: articlePage.stored() });
  assert.equal(newVersion.badge.hidden, false);
});

test('merely viewing the homepage does not mark articles as read', () => {
  const harness = run({ posts: [entry('/article/', NOW)] });
  assert.equal(harness.writes(), 0);
});

test('different readers have independent read state', () => {
  const firstReader = entry('/article/', NOW);
  const otherReader = entry('/article/', NOW);
  run({ posts: [firstReader], saved: JSON.stringify({ '/article': NOW }) });
  run({ posts: [otherReader] });
  assert.equal(firstReader.badge.hidden, true);
  assert.equal(otherReader.badge.hidden, false);
});

test('back navigation and other-tab storage changes refresh the badges', () => {
  const post = entry('/article/', NOW);
  const harness = run({ posts: [post] });
  harness.setSaved(JSON.stringify({ '/article': NOW }));
  harness.events.pageshow();
  assert.equal(post.badge.hidden, true);
  harness.setSaved(null);
  harness.events.storage({ key: null });
  assert.equal(post.badge.hidden, false);
  harness.setSaved(JSON.stringify({ '/article': NOW }));
  harness.events.storage({ key: KEY });
  assert.equal(post.badge.hidden, true);
});

test('returning to a visible tab rechecks elapsed time', () => {
  const post = entry('/article/', NOW - 71 * HOUR);
  const harness = run({ posts: [post] });
  harness.advance(2 * HOUR);
  harness.events.visibilitychange();
  assert.equal(post.badge.hidden, true);
});

test('encrypted articles are marked read only after they have been unlocked', () => {
  const harness = run({ article: entry('/private/', NOW), locked: true });
  assert.equal(harness.writes(), 0);
  harness.unlock();
  harness.events['hexo-blog-decrypt']();
  assert.equal(JSON.parse(harness.stored())['/private'], NOW);
  harness.events['hexo-blog-decrypt']();
  assert.equal(harness.writes(), 1);
});

test('invalid or unavailable browser storage does not break reading or expiration', () => {
  for (const saved of ['{bad json', '[]', '"string"', 'null']) {
    const post = entry('/article/', NOW);
    run({ posts: [post], saved });
    assert.equal(post.badge.hidden, false);
  }
  assert.doesNotThrow(() => run({ article: entry('/article/', NOW), blockedStorage: true }));
  const post = entry('/article/', NOW - 73 * HOUR);
  run({ posts: [post], blockedStorage: true });
  assert.equal(post.badge.hidden, true);
});

test('initialization waits for DOM readiness when needed', () => {
  const post = entry('/article/', NOW);
  const harness = run({ posts: [post], loading: true });
  assert.equal(post.badge.hidden, true);
  harness.events.DOMContentLoaded();
  assert.equal(post.badge.hidden, false);
});
