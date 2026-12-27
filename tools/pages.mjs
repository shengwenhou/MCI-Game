// 由 tools/page.html 與 js/lang/ 產生四種語言的網頁：index.html、en/、ja/、th/。
// 每種語言各有一頁，貼到 Facebook、LINE 時才會顯示該語言的標題與預覽圖。
// 用法：node tools/pages.mjs            改過 page.html 或語言檔的 page 之後執行
//       node tools/pages.mjs --check    只檢查網頁是否為最新（tools/test.mjs 會執行）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LANGS = ['zh', 'en', 'ja', 'th'];
export const SITE = 'https://shengwenhou.github.io/MCI-Game/';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function build() {
  const template = fs.readFileSync(path.join(ROOT, 'tools/page.html'), 'utf8');
  const all = await Promise.all(LANGS.map(async (code) => ({ code, t: (await import(`../js/lang/${code}.js`)).default })));
  const alternates = [...all.map(({ t }) => [t.tag, t.path]), ['x-default', '']]
    .map(([tag, dir]) => `  <link rel="alternate" hreflang="${tag}" href="${SITE}${dir}">`).join('\n');
  return all.map(({ t }) => {
    const base = t.path ? '../' : '';
    const langs = all.map(({ t: o }) => (o === t ? `<span lang="${o.tag}" aria-current="true">${o.label}</span>` : `<a href="${base}${o.path}" lang="${o.tag}" hreflang="${o.tag}">${o.label}</a>`)).join('');
    const words = {
      ...t.page, tag: t.tag, og: t.og, path: t.path, name: t.name, image: t.image, webfont: t.webfont, site: SITE, base, langs, alternates,
      ok: t.hud.ok, soundOff: t.hud.soundOff, hudHint: t.hud.hint, generated: '本頁由 tools/pages.mjs 產生，請改 tools/page.html 或 js/lang/，不要直接修改',
    };
    const html = template.replace(/{{(\w+)}}/g, (_, k) => {
      if (typeof words[k] !== 'string') throw new Error(`${t.label} 缺少 page.${k}`);
      return words[k];
    });
    return { file: `${t.path}index.html`, html };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const stale = [];
  for (const { file, html } of await build()) {
    const to = path.join(ROOT, file);
    if (fs.existsSync(to) && fs.readFileSync(to, 'utf8') === html) continue;
    stale.push(file);
    if (process.argv.includes('--check')) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, html);
  }
  if (process.argv.includes('--check')) { console.log(stale.length ? `需要重新產生：${stale.join('、')}` : '網頁都是最新'); process.exitCode = stale.length ? 1 : 0; } else console.log(stale.length ? `已更新：${stale.join('、')}` : '沒有變動');
}
