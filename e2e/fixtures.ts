import { test as base, expect } from '@playwright/test';

// Browser contexts start empty. Only requests to the test server and explicit fixtures are allowed.
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === baseURL || ['blob:', 'data:'].includes(url.protocol)) return route.continue();
      if (url.hostname === 'tiles.example.test') {
        return route.fulfill({
          contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' },
          body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
        });
      }
      errors.push('Unexpected request to ' + url.origin + url.pathname);
      return route.abort();
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});

export { expect };
