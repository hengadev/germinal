// Draw the startup images of the installed Admin and Staff apps on iPhone and iPad.
//   node docs/brand/logo-explorations/src/startup-images.mjs
//   (CHROME_PATH=/path/to/chrome to use another Chromium than Playwright's or the system Chrome)
// iOS shows one while the app starts, if it is exactly the size of the screen: one picture of the
// launch screen per screen size (src/lib/server/startup-devices.json) and per app, into
// static/splash/. The launch screen (src/lib/components/launch/LaunchScreen.svelte) then takes
// over in the same place: the drawing below is that component's, keep the two in step.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const out = join(root, 'static/splash');
const devices = JSON.parse(readFileSync(join(root, 'src/lib/server/startup-devices.json'), 'utf8'));
const labels = JSON.parse(readFileSync(join(root, 'src/lib/server/launch-labels.json'), 'utf8'));
const logo = readFileSync(join(root, 'docs/brand/logo/germinal-currentcolor.svg'), 'utf8');
const logoBox = logo.match(/viewBox="([^"]+)"/)[1];
const logoPath = logo.match(/ d="([^"]+)"/)[1];

// The launch screen, as LaunchScreen.svelte draws it: ink, the logo 60% of the width (320px at
// most) in the middle of the screen, the app's name under it.
const page = (app) => `<!doctype html><style>
  html, body { margin: 0; height: 100%; }
  body { display: grid; place-items: center; background: #171717; color: #fff; }
  .lockup { width: min(60vw, 320px); }
  svg { display: block; width: 100%; height: auto; fill: currentColor; }
  .label { opacity: 0.7; }
</style>
<div class="lockup">
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="${logoBox}"><path d="${logoPath}"/></svg>
  <svg class="label" xmlns="http://www.w3.org/2000/svg" viewBox="0 -45.8 403.2 47.3"><path d="${labels[app]}"/></svg>
</div>`;

const browser = process.env.CHROME_PATH
  ? await chromium.launch({ executablePath: process.env.CHROME_PATH })
  : await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const { width, height, scale, landscape } of devices) {
  const screens = [[width, height]];
  if (landscape) screens.push([height, width]);
  for (const [w, h] of screens) {
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    const tab = await context.newPage();
    for (const app of ['admin', 'staff']) {
      await tab.setContent(page(app));
      writeFileSync(join(out, `${app}-${w * scale}x${h * scale}.png`), await tab.screenshot({ type: 'png' }));
    }
    await context.close();
  }
}
await browser.close();
console.log(`wrote ${readdirSync(out).length} images to static/splash/`);
