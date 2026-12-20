// Rasterise the chosen icons into the site's static/ folder.
//   node docs/brand/logo-explorations/src/icons.mjs     (after export.py has written docs/brand/logo/)
// icon.svg (GER MI NAL)  -> static/pwa-192x192.png, static/pwa-512x512.png
// icon-small.svg (the G) -> static/favicon-16x16.png, static/favicon-32x32.png, static/favicon.ico (16, 32, 48)
// icon-admin.svg         -> static/pwa-admin-192x192.png, static/pwa-admin-512x512.png
// icon-admin-small.svg   -> static/favicon-admin.ico (16, 32, 48)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const logo = join(root, 'docs/brand/logo');
const out = join(root, 'static');

// Playwright's own Chromium if installed, else the system Chrome
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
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

for (const px of [192, 512]) writeFileSync(join(out, `pwa-${px}x${px}.png`), await png('icon.svg', px));
const small = [];
for (const px of [16, 32, 48]) small.push({ px, data: await png('icon-small.svg', px) });
writeFileSync(join(out, 'favicon-16x16.png'), small[0].data);
writeFileSync(join(out, 'favicon-32x32.png'), small[1].data);
writeFileSync(join(out, 'favicon.ico'), ico(small));
// the admin and staff sites (hooks.server.ts swaps them in by domain)
for (const px of [192, 512]) writeFileSync(join(out, `pwa-admin-${px}x${px}.png`), await png('icon-admin.svg', px));
const adminSmall = [];
for (const px of [16, 32, 48]) adminSmall.push({ px, data: await png('icon-admin-small.svg', px) });
writeFileSync(join(out, 'favicon-admin.ico'), ico(adminSmall));
await browser.close();
console.log('wrote static/pwa-192x192.png, pwa-512x512.png, favicon-16x16.png, favicon-32x32.png, favicon.ico,');
console.log('      pwa-admin-192x192.png, pwa-admin-512x512.png, favicon-admin.ico');
