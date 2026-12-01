'use strict';

const { parseDocument } = require('htmlparser2');
const { textContent } = require('domutils');
const serialize = require('dom-serializer').default;
const { escapeUTF8 } = require('entities');

function createTag(name, attribs, children = []) {
  const node = { type: 'tag', name, attribs, children };
  children.forEach(child => { child.parent = node; });
  return node;
}

function createText(data) {
  return { type: 'text', data };
}

function addClass(node, className) {
  const classes = new Set((node.attribs.class || '').split(/\s+/).filter(Boolean));
  classes.add(className);
  node.attribs.class = [...classes].join(' ');
}

function readFloor(node) {
  const breakIndex = node.children.findIndex(child => child.name === 'br');
  const heading = node.children.slice(0, breakIndex < 0 ? undefined : breakIndex);
  const text = heading.map(child => child.type === 'text' ? child.data : textContent(child)).join('').trim();
  const hasUserIcon = /^👤\s*/u.test(text);
  const label = text.replace(/^👤\s*/u, '');
  if (!label) return null;

  if (breakIndex >= 0 && (hasUserIcon || /^(?:\d+L|楼主)(?:\s|$)/u.test(label))) {
    return { label, number: label.match(/^(\d+)L(?:\s|$)/u)?.[1] || '', body: node.children.slice(breakIndex + 1) };
  }

  // Some opening posts put the author and body on the same line.
  const opening = label.match(/^楼主\s+([\s\S]+)$/u);
  if (opening && node.children.length === 1 && node.children[0].type === 'text') {
    return { label: '楼主', number: '', body: [createText(opening[1])] };
  }
  return null;
}

function serializeUtf8(nodes) {
  // dom-serializer 1.x encodes Chinese as entities, which the site's HTML
  // compressor escapes again. Escape HTML delimiters while retaining Unicode.
  const rawTextTags = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext', 'noscript']);
  function escapeNodes(items) {
    for (const node of items) {
      if (node.type === 'text' && !rawTextTags.has(node.parent?.name)) node.data = escapeUTF8(node.data);
      if (node.attribs) {
        for (const key of Object.keys(node.attribs)) node.attribs[key] = escapeUTF8(node.attribs[key]);
      }
      if (node.children) escapeNodes(node.children);
    }
  }
  escapeNodes(nodes);
  return serialize(nodes, { decodeEntities: false });
}

function formatForumStream(content) {
  if (typeof content !== 'string' || !content) return content || '';

  // Hexo can pass already-encoded entities here; decode them once before
  // rebuilding the floor markup so the published page renders real text.
  const document = parseDocument(content, { decodeEntities: true });
  let floorCount = 0;

  function visit(nodes) {
    for (const node of nodes) {
      if (node.type !== 'tag') continue;

      if (node.name === 'p') {
        if ((node.attribs.class || '').split(/\s+/).includes('forum-stream-floor')) continue;
        const floorInfo = readFloor(node);
        if (floorInfo) {
          const avatar = createTag('span', {
            class: 'forum-floor-avatar',
            'aria-hidden': 'true',
          }, [createText('≈')]);
          const floor = createTag('span', {
            class: 'forum-floor-label',
          }, [createText(floorInfo.label)]);
          const body = createTag('span', {
            class: 'forum-floor-body',
          }, floorInfo.body);
          const line = createTag('span', {
            class: 'forum-floor-line',
          }, [body]);

          node.children = [avatar, floor, line];
          node.children.forEach(child => { child.parent = node; });
          node.attribs = node.attribs || {};
          if (floorInfo.number) node.attribs['data-forum-floor'] = floorInfo.number;
          addClass(node, 'forum-stream-floor');
          floorCount += 1;
          continue;
        }
      }

      if (node.name === 'p' && /^[-—–]{1,2}\s*.+\s*[-—–]{1,2}$/u.test(textContent(node).trim())) {
        node.attribs = node.attribs || {};
        addClass(node, 'forum-stream-notice');
      }

      if (node.children) visit(node.children);
    }
  }

  visit(document.children);
  return floorCount
    ? serializeUtf8(document.children)
    : content;
}

module.exports = { formatForumStream };

if (typeof hexo !== 'undefined') {
  hexo.extend.helper.register('forum_stream_content', formatForumStream);
  // Run before password encryption (priority 1000), keeping every <p> in place.
  hexo.extend.filter.register('after_post_render', data => {
    if (data.forum_skin === 'stream') data.content = formatForumStream(data.content);
    return data;
  }, 900);
}
