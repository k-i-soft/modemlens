import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// release/web/deploy is the only way ModemLens reaches modemlens.k-i-soft.ch (the release platform
// runs it). It is read here as text, never run: the Node image of the build has no Python.
const PATH = 'release/web/deploy';
const code = readFileSync(PATH, 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('#'))
  .join('\n');
const upload = /def upload\([\s\S]*?\n\n\n/.exec(code)![0];
const syncs = upload.split('rp.s3_sync(').slice(1);

describe('release deploy', () => {
  test('the service worker goes up last, once, and is left out of the bulk upload', () => {
    expect(syncs.at(-1)).toContain('rel == "sw.js"');
    expect(syncs.filter((s) => s.includes('"sw.js"'))).toHaveLength(2);
    const bulk = syncs.find((s) => s.includes('not rel.startswith("assets/")'))!;
    expect(bulk).toMatch(/rel not in \("sw\.js", "manifest\.webmanifest"\)/);
  });

  test('hashed assets are cached for a year and never deleted', () => {
    const assets = syncs.find((s) => s.includes('prefix="assets/"'))!;
    expect(assets).toContain('cache_control=IMMUTABLE');
    expect(assets).not.toContain('delete=True');
    expect(code).toContain('IMMUTABLE = "public, max-age=31536000, immutable"');
  });

  test('the manifest and the worker get their content types', () => {
    expect(upload).toContain('content_type_override="application/manifest+json"');
    expect(upload).toContain('content_type_override="text/javascript; charset=utf-8"');
  });

  test('the release is checked live before it counts', () => {
    expect(code.indexOf('rp.invalidate(')).toBeLessThan(code.lastIndexOf('smoke(t)'));
    expect(code).toContain('/version.json');
  });
});
