// 語言：由網頁的 <html lang> 決定，每種語言各有自己的網頁（見 tools/pages.mjs）。
// 規則、評分與 3D 程式只用代碼，玩家看得到的字全部放在 js/lang/，四個檔案的結構相同。
const CODES = { 'zh-Hant': 'zh', en: 'en', ja: 'ja', th: 'th' };
export const lang = CODES[globalThis.document?.documentElement?.lang] || 'zh';
export const { default: t } = await import(`./lang/${lang}.js`);

// 估計文字在圖表裡的寬度：中日文約等於字級，英文約六成，泰文疊在上下的符號不占寬度
export const roughWidth = (text, size) => [...text].reduce((w, ch) => w + (/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/.test(ch) ? 0 : ch < '\u2000' ? 0.6 : 1), 0) * size;
