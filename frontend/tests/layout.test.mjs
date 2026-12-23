import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

test('navigation renders the signed-in identity and the same live unread count in both menus', async (t) => {
  const server = await createServer({
    configFile: false,
    envFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  });
  t.after(() => server.close());
  const { default: Layout } = await server.ssrLoadModule('/src/components/layout/MainLayout.jsx');
  const { NotificationContext } = await server.ssrLoadModule('/src/hooks/useNotificationRuntime.js');
  const { authSession } = await server.ssrLoadModule('/src/services/authSession.js');
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      success: true,
      data: {
        user: { id: 'user', name: 'Fleet Tester', email: 'tester@example.test' },
        organization: { id: 'org', name: 'Test Fleet', slug: 'test' },
        memberId: 'member',
        role: 'VIEWER',
        accessToken: 'local-test',
        expiresIn: 900,
      },
    }),
  );
  const { default: App } = await server.ssrLoadModule('/src/App.jsx');
  const visit = (path) => renderToStaticMarkup(h(MemoryRouter, { initialEntries: [path] }, h(App)));
  assert.match(visit('/login'), /Welcome back/);
  assert.match(visit('/register'), /Create your account/);
  assert.match(visit('/login'), /href="\/forgot-password"/);
  const recovery = visit('/forgot-password');
  for (const markup of [visit('/login'), visit('/register'), recovery]) {
    assert.match(markup, /Refresh CAPTCHA/);
    assert.match(markup, /name="answer"/);
    assert.match(markup, /aria-describedby="captcha-question"/);
    assert.match(markup, /type="submit" disabled/);
  }
  assert.match(recovery, /Touch ID/);
  assert.doesNotMatch(recovery, /reset-code|name="code"/);
  assert.match(recovery, /name="email"/);
  assert.match(recovery, /name="password"/);
  assert.match(recovery, /name="confirm"/);
  assert.match(recovery, /Reset password/);
  assert.match(recovery, /href="\/login"/);
  for (const path of [
    '/',
    '/vehicles',
    '/drivers/123',
    '/shipments',
    '/analytics',
    '/settings',
    '/ai',
    '/audit-logs',
    '/tracking',
    '/unknown',
  ]) {
    assert.equal(visit(path), '', path + ' must redirect without rendering protected content');
  }
  await authSession.login({ email: 'tester@example.test', password: 'test-only' });
  assert.equal(visit('/forgot-password'), '');
  assert.match(visit('/audit-logs'), /Access denied/);
  const render = (unread) =>
    renderToStaticMarkup(
      h(
        MemoryRouter,
        { initialEntries: ['/maintenance'] },
        h(NotificationContext.Provider, { value: { unread } }, h(Layout)),
      ),
    );
  const markup = render(4);
  assert.match(markup, /Fleet Tester/);
  assert.match(markup, /VIEWER/);
  assert.doesNotMatch(markup, /Audit Logs/);
  assert.match(markup, /href="\/maintenance"/);
  assert.match(markup, /Notifications, 4 unread/);
  assert.match(markup, /class="count">4</);
  const read = render(0);
  assert.doesNotMatch(read, /class="count"|notification-dot/);
  await authSession.logout();
  assert.equal(visit('/'), '');
  assert.match(visit('/login'), /Welcome back/);
});
