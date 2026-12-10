(function exposePortalYspRelease(global) {
  'use strict';

  const MANIFEST_URL = '/ysp/ysp-build.json';
  const APPLICATION = 'ysp-frontend-next';
  const BASE_PATH = '/ysp/';
  const BUILD_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

  function parseManifest(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const application = String(value.application || '').trim();
    const basePath = String(value.basePath || '').trim();
    const buildId = String(value.buildId || '').trim();
    if (application !== APPLICATION || basePath !== BASE_PATH || !BUILD_ID_PATTERN.test(buildId)) return null;
    return Object.freeze({ application, basePath, buildId });
  }

  function parseUrl(value, baseHref) {
    try {
      return new URL(value, baseHref || global.location?.href || 'http://127.0.0.1/');
    } catch {
      return null;
    }
  }

  function isCanonicalYspUrl(target, manifest = null) {
    const basePath = manifest?.basePath || BASE_PATH;
    return Boolean(target && target.pathname.startsWith(basePath));
  }

  function getBuildId(value, baseHref) {
    const target = parseUrl(value, baseHref);
    return isCanonicalYspUrl(target) ? target.searchParams.get('v') || '' : '';
  }

  function applyBuild(value, manifestValue, baseHref) {
    const manifest = parseManifest(manifestValue);
    const target = parseUrl(value, baseHref);
    if (!manifest || !isCanonicalYspUrl(target, manifest)) return null;
    target.searchParams.set('v', manifest.buildId);
    return target.href;
  }

  function applyRefresh(value, manifestValue, nonce, baseHref) {
    const manifest = manifestValue ? parseManifest(manifestValue) : null;
    const target = parseUrl(value, baseHref);
    if (!isCanonicalYspUrl(target, manifest)) return null;
    if (manifest) target.searchParams.set('v', manifest.buildId);
    target.searchParams.set('refresh', String(nonce || Date.now()));
    return target.href;
  }

  function needsUpdate(value, manifestValue, baseHref) {
    const manifest = parseManifest(manifestValue);
    const target = parseUrl(value, baseHref);
    if (!manifest || !isCanonicalYspUrl(target, manifest)) return false;
    return target.searchParams.get('v') !== manifest.buildId;
  }

  async function fetchManifest(fetchImpl = global.fetch?.bind(global), { signal } = {}) {
    if (typeof fetchImpl !== 'function') throw new Error('ysp_manifest_fetch_unavailable');
    const response = await fetchImpl(MANIFEST_URL, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal
    });
    if (!response?.ok) throw new Error(`ysp_manifest_${response?.status || 'unavailable'}`);
    const manifest = parseManifest(await response.json());
    if (!manifest) throw new Error('ysp_manifest_invalid');
    return manifest;
  }

  global.PortalYspRelease = Object.freeze({
    MANIFEST_URL,
    parseManifest,
    fetchManifest,
    getBuildId,
    applyBuild,
    applyRefresh,
    needsUpdate
  });
})(globalThis);
