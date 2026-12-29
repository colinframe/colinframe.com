#!/usr/bin/env node
/*
 * Check that a post's cover survives every crop the theme puts it through.
 *
 * The hero and the cards are `background-size: cover` divs whose aspect
 * ratio changes with the viewport, so the same picture is cropped a dozen
 * different ways. Rather than guess at those ratios, this measures the real
 * boxes out of the DOM of the built site, works out the centred cover crop
 * for each, and reports whether the zones you name survive it.
 *
 * It serves the built site to a headless Chromium by intercepting requests
 * to the live domain, so nothing needs to be running and the network is not
 * touched.
 *
 *   node check_crops.js --site _site --slug my-post --tag work \
 *        --cover 2000x1294 \
 *        --zone 396,223,1560,1070:lettering \
 *        --zone 326,183,1630,1110:the-whole-sign
 *
 * Zone coordinates are in the pixels of the cover file as published, not of
 * the original upload. Name at least the part that must not be clipped;
 * naming a second, more generous zone is useful because it tells you whether
 * a reported clip is eating something that matters or just trimming a border.
 *
 * Exit status is 1 if the FIRST zone is clipped anywhere, so this can gate a
 * commit. Later zones are reported but do not fail the run.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i === -1 ? fallback : args[i + 1];
};
const all = (name) => args.reduce(
  (acc, v, i) => (v === '--' + name ? [...acc, args[i + 1]] : acc), []);

const SITE = path.resolve(opt('site', '_site'));
const SLUG = opt('slug');
const TAG = opt('tag');
const COVER = opt('cover');
const VIEWPORTS = (opt('viewports', '360,390,768,1024,1280,1440,1920,2560'))
  .split(',').map(Number);

if (!SLUG || !TAG || !COVER) {
  console.error('need --slug, --tag and --cover WxH (see the header comment)');
  process.exit(2);
}
const [IW, IH] = COVER.split('x').map(Number);

const ZONES = all('zone').map((z) => {
  const [nums, label] = z.split(':');
  const [x0, y0, x1, y1] = nums.split(',').map(Number);
  return { label: label || 'zone', x0, y0, x1, y1 };
});
if (!ZONES.length) {
  console.error('need at least one --zone x0,y0,x1,y1:label');
  process.exit(2);
}

// background-size: cover, background-position: centre.
const coverCrop = (boxW, boxH) => {
  const s = Math.max(boxW / IW, boxH / IH);
  const vw = boxW / s, vh = boxH / s;
  return {
    x0: (IW - vw) / 2, y0: (IH - vh) / 2,
    x1: (IW + vw) / 2, y1: (IH + vh) / 2,
  };
};

const CTYPE = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.xml': 'application/xml', '.txt': 'text/plain', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.gif': 'image/gif',
};

const serveLocally = (page) =>
  page.route('**://www.colinframe.com/**', (route) => {
    const url = new URL(route.request().url());
    let file = path.join(SITE, decodeURIComponent(url.pathname));
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    } catch { /* not a directory */ }
    if (!fs.existsSync(file) && fs.existsSync(file + '.html')) file += '.html';
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
    const ct = CTYPE[path.extname(file).toLowerCase()]
      || 'application/octet-stream';
    return route.fulfill({ status: 200, contentType: ct,
      body: fs.readFileSync(file) });
  });

(async () => {
  const browser = await chromium.launch();
  const rows = [];
  let firstZoneFailures = 0;

  for (const width of VIEWPORTS) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await serveLocally(page);

    const places = [
      ['post hero', `https://www.colinframe.com/${SLUG}`, '.post-full-image'],
      ['home card', 'https://www.colinframe.com/',
        `.post-card-image-link[href$="${SLUG}"] .post-card-image, ` +
        `a[href$="${SLUG}"] .post-card-image`],
      ['tag card', `https://www.colinframe.com/tag/${TAG}/`,
        '.post-card-image'],
    ];

    for (const [label, url, selector] of places) {
      await page.goto(url);
      const box = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      }, selector);

      if (!box || !box.w) {
        rows.push({ width, label, box: 'not rendered', crop: '', zones: [] });
        continue;
      }

      const c = coverCrop(box.w, box.h);
      const zones = ZONES.map((z, i) => {
        const slack = Math.round(Math.min(
          z.x0 - c.x0, z.y0 - c.y0, c.x1 - z.x1, c.y1 - z.y1));
        if (slack < 0 && i === 0) firstZoneFailures++;
        return { label: z.label, slack };
      });
      rows.push({
        width, label,
        box: `${Math.round(box.w)}x${Math.round(box.h)} ` +
             `(${(box.w / box.h).toFixed(2)}:1)`,
        crop: `src x ${Math.round(c.x0)}-${Math.round(c.x1)} ` +
              `y ${Math.round(c.y0)}-${Math.round(c.y1)}`,
        zones,
      });
    }
    await page.close();
  }
  await browser.close();

  const pad = (s, n) => String(s).padEnd(n);
  console.log(`cover ${IW}x${IH}, zones: ` +
    ZONES.map((z) => `${z.label} ${z.x0},${z.y0}-${z.x1},${z.y1}`).join('; '));
  console.log();
  for (const r of rows) {
    const z = r.zones.map((v) => `${v.label}: ` +
      (v.slack >= 0 ? `whole, ${v.slack}px spare`
                    : `CLIPPED ${-v.slack}px`)).join('   ');
    console.log('  ' + pad(r.width, 6) + pad(r.label, 11) +
                pad(r.box, 22) + pad(r.crop, 30) + z);
  }

  const total = rows.filter((r) => r.zones.length).length;
  console.log(`\n${total} crops checked, ` +
    `${ZONES[0].label} clipped in ${firstZoneFailures}`);
  for (let i = 1; i < ZONES.length; i++) {
    const n = rows.filter((r) => (r.zones[i] || {}).slack < 0).length;
    console.log(`${' '.repeat(String(total).length)}  ` +
      `${ZONES[i].label} clipped in ${n} (not a failure on its own)`);
  }
  process.exit(firstZoneFailures ? 1 : 0);
})();
