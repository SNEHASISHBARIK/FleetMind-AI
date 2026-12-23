import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

test('every lazy page can load and render for an authenticated account', async (t) => {
  // Browser origin is needed by the Socket.IO endpoint module.
  globalThis.window = { location: { origin: 'http://localhost:5173' } };
  t.after(() => { delete globalThis.window; });
  const server = await createServer({
    configFile: false,
    envFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  });
  t.after(() => server.close());
  const { authSession } = await server.ssrLoadModule('/src/services/authSession.js');
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      success: true,
      data: {
        user: { id: 'user', name: 'Page Tester', email: 'pages@example.test' },
        organization: { id: 'org', name: 'Test fleet', slug: 'test' },
        memberId: 'member',
        role: 'OWNER',
        accessToken: 'test-only',
        expiresIn: 900,
      },
    }),
  );
  await authSession.login({});
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const pages = [...app.matchAll(/lazy\(\(\) => import\('([^']+)'\)\)/g)];
  assert.equal(pages.length, 21);
  for (const [, relative] of pages) {
    const { default: Page } = await server.ssrLoadModule('/src/' + relative.replace(/^\.\//, ''));
    assert.doesNotThrow(() => renderToStaticMarkup(h(MemoryRouter, null, h(Page))), relative);
  }
});
