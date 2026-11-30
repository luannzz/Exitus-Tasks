import { chromium } from 'playwright';
import fs from 'fs';
export const BASE = 'http://127.0.0.1:5199/';
const seed = JSON.parse(fs.readFileSync(new URL('./seed.json', import.meta.url)));
export async function launch(opts = {}) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--font-render-hinting=none'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: opts.scale || 2, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', ...opts.ctx });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  return { browser, ctx, page };
}
export async function seedAs(page, userKey, { login = true } = {}) {
  await page.goto(BASE);
  await page.evaluate(({ seed, userKey, login }) => {
    localStorage.clear();
    localStorage.setItem('taskflow_data_store', JSON.stringify(seed.store));
    localStorage.setItem('taskflow_registered_users', JSON.stringify(seed.registered));
    if (login) {
      const u = seed.users[userKey];
      localStorage.setItem('taskflow_current_user', JSON.stringify(seed.registered[u.email].profile));
    }
  }, { seed, userKey, login });
  await page.reload();
  await page.waitForTimeout(1500);
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
