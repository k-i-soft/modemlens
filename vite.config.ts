import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * The version lives in VERSION, which the release platform raises with every build (RP-MODEMLENS);
 * package.json's version is not used.
 */
const pkg = { version: readFileSync(new URL('./VERSION', import.meta.url), 'utf8').trim() };

/** The commit of the build: RP_COMMIT from a release platform build (its source has no .git), else git. */
function gitCommit(): string {
  if (process.env.RP_COMMIT) return process.env.RP_COMMIT.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

/** The build as the page shows it; App.vue builds the same string from the two defines below. */
const BUILD = `${pkg.version} (${gitCommit()})`;

/**
 * Writes version.json next to the page. The page asks for it past the worker and the HTTP cache, so it
 * learns about a newer build even when a slow network made the worker serve the saved, older page.
 */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ build: BUILD })}\n` });
    },
  };
}

/** Puts the landing page and its structured data into index.html, see src/ui/prerender.ts. */
function prerenderLanding(): Plugin {
  return {
    name: 'modemlens-prerender-landing',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        const server = await createServer({
          configFile: false,
          logLevel: 'silent',
          appType: 'custom',
          server: { middlewareMode: true, hmr: false, ws: false, watch: null },
          optimizeDeps: { noDiscovery: true, include: [] },
          plugins: [vue()],
        });
        try {
          const { landingHtml, structuredData } = await server.ssrLoadModule('/src/ui/prerender.ts');
          return html
            .replace('<div id="app"></div>', `<div id="app">${await landingHtml()}</div>`)
            .replace('</head>', `<script type="application/ld+json">${structuredData()}</script></head>`);
        } finally {
          await server.close();
        }
      },
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __GIT_COMMIT__: JSON.stringify(gitCommit()),
  },
  plugins: [
    vue(),
    prerenderLanding(),
    versionFile(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      // A registration script file, never an inline script, so a strict CSP works.
      injectRegister: 'script',
      // The manifest lives in public/ and is linked from index.html.
      manifest: false,
      workbox: {
        // Precache the app shell only. The one runtime route below is the page itself, so the worker
        // never touches other origins; workbox routes only same-origin GET requests.
        globPatterns: ['**/*.{js,css,html,svg,webmanifest}'],
        // The page itself loads network first: online it is always the newest build. A page served from
        // the cache kept people on an old build after a deploy. The precached index.html is only the
        // offline fallback, and with directoryIndex off it never answers "/" on its own.
        navigateFallback: null,
        directoryIndex: null,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.mode === 'navigate' && url.pathname === '/',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'modemlens-page',
              networkTimeoutSeconds: 4,
              matchOptions: { ignoreSearch: true },
              precacheFallback: { fallbackURL: 'index.html' },
            },
          },
        ],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
  },
});
