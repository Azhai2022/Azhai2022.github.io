'use strict';

// Resolve the manual update or publication date before pagination.
hexo.model('Post').schema.virtual('homepage_sort_date').get(function () {
  for (const value of [this.update_date, this.date]) {
    if (!value) continue;
    const timestamp = new Date(value).getTime();
    if (Number.isFinite(timestamp)) return timestamp;
  }
  return 0;
});

let postNavigation;

hexo.extend.filter.register('before_generate', () => {
  postNavigation = null;
});

hexo.extend.helper.register('homepage_post_navigation', function (post) {
  if (!postNavigation) {
    const posts = this.site.posts.sort(this.config.index_generator.order_by).toArray();
    // Match the index generator's stable sort for manually pinned posts.
    posts.sort((a, b) => (b.sticky || 0) - (a.sticky || 0));
    postNavigation = new Map(posts.map((item, index) => [item._id, {
      prev: posts[index - 1],
      next: posts[index + 1],
    }]));
  }
  return postNavigation.get(post._id) || {};
});
