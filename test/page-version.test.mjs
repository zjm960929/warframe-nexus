import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getPageVersion, withPageVersion } from '../public/js/page-version.js';

const docFor = (version) => ({
  baseURI: 'https://nexus.example/',
  querySelector: () => ({ content: version }),
});

test('page version is read from a valid meta tag and attached without altering the endpoint', () => {
  const doc = docFor('1.3.5');
  assert.equal(getPageVersion(doc), '1.3.5');
  const original = new URL('https://nexus.example/api/worldstate?lang=zh&region=global');
  const versioned = withPageVersion(original, doc);
  assert.equal(versioned.pathname, '/api/worldstate');
  assert.equal(versioned.searchParams.get('lang'), 'zh');
  assert.equal(versioned.searchParams.get('v'), '1.3.5');
  assert.equal(original.searchParams.has('v'), false);
});

test('malformed or missing page versions are never sent upstream', () => {
  for (const doc of [undefined, docFor(''), docFor('<script>'), docFor('1'.repeat(40))]) {
    const original = new URL('https://nexus.example/api/weapon-stores');
    assert.equal(getPageVersion(doc), '');
    assert.equal(withPageVersion(original, doc), original);
  }
});

test('source page version metadata stays in sync with the package version', () => {
  const packageVersion = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ).version;
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, new RegExp(`<meta name="wf-nexus-version" content="${packageVersion.replaceAll('.', '\\.')}">`));
});

test('release metadata and documentation stay in sync with the package version', () => {
  const packageVersion = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  ).version;
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.equal(lock.version, packageVersion);
  assert.equal(lock.packages[''].version, packageVersion);
  for (const relative of ['public/index.html', 'docs/index.html']) {
    const html = readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
    assert.match(
      html,
      new RegExp(`<meta name="wf-nexus-version" content="${packageVersion.replaceAll('.', '\\.')}">`),
      `${relative} meta version`,
    );
    assert.match(
      html,
      new RegExp(`<p class="footer-version">${packageVersion.replaceAll('.', '\\.')}</p>`),
      `${relative} footer version`,
    );
  }
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, new RegExp(`The current release is \\*\\*v${packageVersion.replaceAll('.', '\\.')}\\*\\*\\.`));
  assert.match(readme, new RegExp(`version=${packageVersion.replaceAll('.', '\\.')}`));
  const readmeZh = readFileSync(new URL('../README.zh.md', import.meta.url), 'utf8');
  assert.match(readmeZh, new RegExp(`当前版本为 \\*\\*v${packageVersion.replaceAll('.', '\\.')}\\*\\*。`));
  assert.match(readmeZh, new RegExp(`version=${packageVersion.replaceAll('.', '\\.')}`));
});
