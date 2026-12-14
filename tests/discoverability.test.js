import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('the homepage avoids unsupported launch claims', async () => {
  const html = await readFile('site/index.html', 'utf8');
  assert.doesNotMatch(html.toLowerCase(), /registered charity|501\(c\)\(3\)|meals served:\s*[1-9]/);
});

test('discovery files consistently use the public custom domain', async () => {
  const home = 'https://onemealforward.dev/';
  const [html, sitemap, robots, readme] = await Promise.all(
    ['site/index.html', 'site/sitemap.xml', 'site/robots.txt', 'README.md']
      .map(path => readFile(path, 'utf8').catch(error => {
        if (error.code === 'ENOENT' && path === 'site/robots.txt') return '';
        throw error;
      }))
  );
  assert.equal(html.match(/<link rel="canonical" href="([^"]+)">/)?.[1], home);
  assert.equal(html.match(/<meta property="og:url" content="([^"]+)">/)?.[1], home);
  assert.equal(html.match(/<meta property="og:image" content="([^"]+)">/)?.[1], home + 'shared-plate.png');
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]), [home]);
  assert.deepEqual(robots.trim().split(/\r?\n/), ['User-agent: *', 'Disallow:', 'Sitemap: ' + home + 'sitemap.xml']);
  assert.ok(readme.includes('](' + home + ')'), 'README links directly to the public homepage');
});
