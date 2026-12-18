import { once } from 'node:events';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base } from '@playwright/test';

const require = createRequire(import.meta.url);

export const test = base.extend({
  page: async ({ page }, use) => {
    await access(new URL('../dist/index.html', import.meta.url));
    const previous = process.env.SENSENOVA_OUT_DIR;
    const directory = await mkdtemp(join(tmpdir(), 'sensenova-e2e-'));
    let server;
    try {
      // serve.js reads the archive path when the module is loaded.
      process.env.SENSENOVA_OUT_DIR = directory;
      delete require.cache[require.resolve('../serve.js')];
      server = require('../serve.js').createServer();
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const origin = `http://127.0.0.1:${server.address().port}`;
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin || /^\/v1\/|\/(generate|models)\/?$/.test(url.pathname)) return route.abort();
        return route.continue();
      });
      await page.goto(origin);
      await page.getByRole('button', { name: /默认项目/ }).waitFor();
      await use(page);
    } finally {
      if (server?.listening) {
        await new Promise((resolve) => {
          server.close(resolve);
          server.closeAllConnections();
        });
      }
      if (previous === undefined) delete process.env.SENSENOVA_OUT_DIR;
      else process.env.SENSENOVA_OUT_DIR = previous;
      await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    }
  },
});
