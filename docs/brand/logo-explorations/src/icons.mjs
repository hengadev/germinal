// Rasterise the chosen icons into the site's static/ folder.
//   node docs/brand/logo-explorations/src/icons.mjs     (after export.py has written docs/brand/logo/)
//   (CHROME_PATH=/path/to/chrome to use another Chromium than Playwright's or the system Chrome)
// Production, from docs/brand/logo/ into static/. Staging, the same names from
// docs/brand/logo/staging/ into static/staging/.
//   icon.svg (GER MI NAL)             -> pwa-192x192.png, pwa-512x512.png
//   icon-admin.svg (and ADMIN)        -> pwa-admin-192x192.png, pwa-admin-512x512.png
//   icon-small.svg (the G)            -> favicon.ico (16, 32, 48)
//   icon-admin-small.svg (the A)      -> favicon-admin.ico (16, 32, 48)
//   icon-staff-small.svg (the S)      -> favicon-staff.ico (16, 32, 48)
// In production, icon-small.svg also gives favicon-16x16.png and favicon-32x32.png.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const logo = join(root, 'docs/brand/logo');
const out = join(root, 'static');

// Playwright's own Chromium if installed, else the system Chrome
const browser = process.env.CHROME_PATH
  ? await chromium.launch({ executablePath: process.env.CHROME_PATH })
  : await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const page = await browser.newPage();

async function png(svgFile, px) {
  const svg = readFileSync(join(logo, svgFile), 'utf8').replace(/^<\?xml[^>]*>\s*/, '');
  await page.setViewportSize({ width: px, height: px });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${px}px;height:${px}px}</style>${svg}`);
  return page.screenshot({ type: 'png', omitBackground: true });
}

// an .ico holding PNG images, one per size (every current browser reads PNG-in-ICO)
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ px, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(px >= 256 ? 0 : px, e); head.writeUInt8(px >= 256 ? 0 : px, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((im) => im.data)]);
}

const written = [];
function write(name, data) {
  writeFileSync(join(out, name), data);
  written.push(name);
}

// dir: '' for production, 'staging/' for staging; the same file names in both
for (const dir of ['', 'staging/']) {
  mkdirSync(join(out, dir), { recursive: true });
  // home-screen icons: the site's and the Staff app's, then the Admin app's
  for (const [svg, name] of [['icon.svg', 'pwa'], ['icon-admin.svg', 'pwa-admin']]) {
    for (const px of [192, 512]) write(`${dir}${name}-${px}x${px}.png`, await png(dir + svg, px));
  }
  // tabs and bookmarks: one capital per site (hooks.server.ts links the one of the domain)
  for (const [svg, name] of [['icon-small.svg', 'favicon'], ['icon-admin-small.svg', 'favicon-admin'], ['icon-staff-small.svg', 'favicon-staff']]) {
    const sizes = [];
    for (const px of [16, 32, 48]) sizes.push({ px, data: await png(dir + svg, px) });
    write(`${dir}${name}.ico`, ico(sizes));
    if (dir === '' && name === 'favicon') {
      write('favicon-16x16.png', sizes[0].data);
      write('favicon-32x32.png', sizes[1].data);
    }
  }
}
await browser.close();
console.log(`wrote ${written.length} files to static/:\n  ${written.join('\n  ')}`);
