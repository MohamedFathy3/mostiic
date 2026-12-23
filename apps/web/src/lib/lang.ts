/** اللغة بتتحفظ في المتصفح، والتبديل بيعمل reload عشان كل الصفحة تتقلب مرة واحدة */
export type Lang = 'ar' | 'en';
const KEY = 'mostiic-lang';
export const lang: Lang = (() => { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; } })();
export const en = lang === 'en';
export const LOCALE = en ? 'en-GB' : 'ar-EG-u-nu-latn';
export function setLang(l: Lang) { try { localStorage.setItem(KEY, l); } catch { /* مش مهم */ } location.reload(); }
document.documentElement.lang = lang;
document.documentElement.dir = en ? 'ltr' : 'rtl';
