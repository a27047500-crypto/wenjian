import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const helperPath = new URL('../public/ysp-release.js', import.meta.url);
const source = readFileSync(helperPath, 'utf8');
const context = vm.createContext({ URL });
vm.runInContext(source, context, { filename: helperPath.pathname });
const release = context.PortalYspRelease;

const manifest = {
  application: 'ysp-frontend-next',
  basePath: '/ysp/',
  buildId: '20260907-ysp-cache-v1'
};

test('manifest contract accepts only the canonical YSP build marker', () => {
  assert.deepEqual({ ...release.parseManifest(manifest) }, manifest);
  assert.equal(release.parseManifest({ ...manifest, application: 'other-app' }), null);
  assert.equal(release.parseManifest({ ...manifest, basePath: '/ysp-preview/' }), null);
  assert.equal(release.parseManifest({ ...manifest, buildId: '../unsafe' }), null);
});

test('build query is outside the hash and preserves the requested YSP route', () => {
  const result = new URL(release.applyBuild(
    '/ysp/?tenant=main#/internal-audit',
    manifest,
    'https://portal.example/portal/'
  ));
  assert.equal(result.pathname, '/ysp/');
  assert.equal(result.searchParams.get('tenant'), 'main');
  assert.equal(result.searchParams.get('v'), manifest.buildId);
  assert.equal(result.hash, '#/internal-audit');
});

test('refresh preserves the live iframe hash and never touches another platform', () => {
  const first = new URL(release.applyRefresh(
    '/ysp/?v=old#/internal-audit',
    manifest,
    'nonce-1',
    'https://portal.example/portal/'
  ));
  const second = new URL(release.applyRefresh(
    first.href,
    manifest,
    'nonce-2',
    'https://portal.example/portal/'
  ));
  assert.equal(first.hash, '#/internal-audit');
  assert.equal(first.searchParams.get('v'), manifest.buildId);
  assert.equal(first.searchParams.get('refresh'), 'nonce-1');
  assert.equal(second.searchParams.get('refresh'), 'nonce-2');
  assert.equal(release.applyRefresh('/qms/#/cases', manifest, 'nonce-3', 'https://portal.example/portal/'), null);
});

test('version comparison detects unversioned and stale YSP frames only', () => {
  assert.equal(release.needsUpdate('/ysp/#/dashboard', manifest, 'https://portal.example/portal/'), true);
  assert.equal(release.needsUpdate('/ysp/?v=old#/dashboard', manifest, 'https://portal.example/portal/'), true);
  assert.equal(release.needsUpdate(`/ysp/?v=${manifest.buildId}#/dashboard`, manifest, 'https://portal.example/portal/'), false);
  assert.equal(release.needsUpdate('/ysp-preview/#/dashboard', manifest, 'https://portal.example/portal/'), false);
});

test('manifest fetch bypasses caches and validates the response before use', async () => {
  let request = null;
  const signal = new AbortController().signal;
  const result = await release.fetchManifest(async (url, options) => {
    request = { url, options };
    return { ok: true, status: 200, json: async () => manifest };
  }, { signal });
  assert.deepEqual({ ...result }, manifest);
  assert.equal(request.url, '/ysp/ysp-build.json');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(request.options.credentials, 'same-origin');
  assert.equal(request.options.headers.Accept, 'application/json');
  assert.equal(request.options.signal, signal);
  await assert.rejects(
    release.fetchManifest(async () => ({ ok: true, status: 200, json: async () => ({ ...manifest, buildId: '' }) })),
    /ysp_manifest_invalid/u
  );
});
