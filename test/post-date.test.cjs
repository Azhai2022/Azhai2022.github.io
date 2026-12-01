'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const pug = require('pug');

const renderDates = Object.fromEntries(['meow', 'zhai-candy', 'zhai-tropical'].map(theme => [
  theme,
  pug.compileFile(path.join(__dirname, `../themes/${theme}/layout/_partial/post/date.pug`)),
]));
const post = {
  date: '2026-10-01',
  updated: '2026-10-26',
  update_date: '2026-10-25',
};

function render(home, fields = {}, locals = {}, theme = 'meow') {
  return renderDates[theme]({
    post: { ...post, ...fields },
    is_home: () => home,
    date: value => value,
    __: key => ({ 'datetime.published': '发布时间', 'datetime.updated': '更新时间' })[key],
    ...locals,
  });
}

test('the home list keeps its update date and adds the chapter update content', () => {
  const html = render(true, { update_content: '更新了（10）' });
  assert.match(html, /<time class="publish-time">更新于：2026-10-25<\/time>/);
  assert.match(html, /fa-book-open/);
  assert.match(html, /更新至：更新了（10）/);
  assert.equal((html.match(/<time\b/g) || []).length, 1);
});

test('article dates stay icon-only labels while update content has a visible label', () => {
  const html = render(false, { update_content: '（10）' });
  assert.match(html, /fa-calendar-plus/);
  assert.match(html, /fa-calendar-check/);
  assert.match(html, /<time class="publish-time">2026-10-01<\/time>/);
  assert.match(html, /<time class="update-time">2026-10-26<\/time>/);
  assert.match(html, /更新至：（10）/);
  const text = html.replace(/<[^>]*>/g, '');
  assert.doesNotMatch(text, /发布时间|更新时间|更新于：/);
});

test('article date icons share a group separate from the update content', () => {
  const html = render(false, { update_content: '（10）' });
  assert.match(html, /<span class="post-date-times">.*<time class="publish-time">.*<time class="update-time">.*<\/span><\/span><span class="post-update-content">/);
  assert.equal((html.match(/class="post-date-times"/g) || []).length, 1);
});

test('article date partial can leave update content for the shared second row', () => {
  const html = render(false, { update_content: '（10）' }, { hide_update_content: true });
  assert.match(html, /class="post-date-times"/);
  assert.doesNotMatch(html, /post-update-content|更新至/);
});

test('missing or blank update content does not add a label or change the layout class', () => {
  for (const home of [true, false]) {
    for (const update_content of [undefined, null, '', '  ']) {
      const html = render(home, { update_content });
      assert.doesNotMatch(html, /post-update-content|has-update-content|更新至/);
    }
  }
});

test('home posts without a manual update date still show the published date', () => {
  const html = render(true, { update_date: null });
  assert.match(html, /fa-calendar-plus/);
  assert.match(html, /<time class="publish-time">2026-10-01<\/time>/);
  assert.doesNotMatch(html, /更新于：/);
});

for (const theme of ['zhai-candy', 'zhai-tropical']) {
  test(`${theme} card dates use manual updates or publication and ignore automatic updates`, () => {
    const cases = [
      { fields: {}, updated: '2026-10-25' },
      { fields: { updated: '2030-01-01' }, updated: '2026-10-25' },
      { fields: { update_date: null } },
      { fields: { update_date: '' } },
      { fields: { update_date: 'invalid' } },
      { fields: { update_date: null, updated: null } },
      { fields: { update_date: 'invalid', updated: 'invalid' } },
    ];
    for (const { fields, updated } of cases) {
      const html = render(true, { ...fields, update_content: '（10）' }, {}, theme);
      const expectedTime = updated ? `更新于：${updated}` : '2026-10-01';
      assert.ok(html.includes(`<time class="publish-time">${expectedTime}</time>`));
      assert.match(html, updated ? /fa-calendar-check/ : /fa-calendar-plus/);
      assert.equal((html.match(/<time\b/g) || []).length, 1);
      assert.match(html, /更新至：（10）/);
    }
    const article = render(false, {}, {}, theme);
    assert.match(article, /<time class="publish-time">2026-10-01<\/time>/);
    assert.match(article, /<time class="update-time">2026-10-26<\/time>/);
  });
}

test('update content is trimmed, kept literal and escaped', () => {
  const html = render(false, { update_content: '  <b>（10）</b> & （11）  ' });
  assert.match(html, /更新至：&lt;b&gt;（10）&lt;\/b&gt; &amp; （11）<\/span>/);
  assert.doesNotMatch(html, /<b>/);
});

test('visible update content follows the same length limit as newsletter data', () => {
  const html = render(false, { update_content: 'x'.repeat(1100) });
  assert.match(html, new RegExp(`更新至：${'x'.repeat(1000)}<`));
  assert.doesNotMatch(html, /x{1001}/);
});
