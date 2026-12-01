'use strict';

const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const versions = new Map();

hexo.extend.filter.register('before_generate', () => versions.clear());

hexo.extend.helper.register('theme_asset_url', function(assetPath) {
  const sourcePath = join(hexo.theme_dir, 'source', assetPath);
  if (!versions.has(sourcePath)) {
    const version = createHash('sha256').update(readFileSync(sourcePath)).digest('hex').slice(0, 12);
    versions.set(sourcePath, version);
  }
  return `${this.url_for(assetPath)}?v=${versions.get(sourcePath)}`;
});
