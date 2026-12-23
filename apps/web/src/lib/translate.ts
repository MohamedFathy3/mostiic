/**
 * الترجمة للإنجليزي: الواجهة مكتوبة بالعربي، ولما اللغة تبقى إنجليزي بنقلب الكلام اللي بيظهر على الشاشة من القاموس.
 * بندوّر على الجملة كاملة، وبعدين بنفس الشكل مع الأرقام، وبعدين حتة حتة بين الفواصل.
 */
type Dict = Record<string, string>;
const NUM = /[0-9\u0660-\u0669]+(?:[.,:/][0-9\u0660-\u0669]+)*%?/g, AR = /[\u0600-\u06FF]/;
let dict: Dict = {};
const exact = (s: string) => dict[s];
function pattern(s: string) {
  const nums: string[] = [], key = s.replace(NUM, (m) => `{${nums.push(m) - 1}}`);
  if (!nums.length) return undefined;
  const t = dict[key];
  return t && t.replace(/\{(\d+)\}/g, (_, i: string) => nums[+i] ?? '');
}
function one(s: string): string | undefined { return exact(s) ?? pattern(s); }
const SEPS: [RegExp, string][] = [[/\s*،\s*/, ', '], [/\s+·\s+/, ' · '], [/\s*:\s+/, ': '], [/\s+–\s+/, ' – ']];
export function tr(raw: string): string {
  if (!AR.test(raw)) return raw;
  const out = tr0(raw);
  return out.includes('،') ? out.replace(/\s*،\s*/g, ', ') : out;
}
function tr0(raw: string): string {
  const lead = raw.match(/^\s*/)![0], tail = raw.match(/\s*$/)![0], s = raw.trim().replace(/\s+/g, ' ');
  const hit = one(s);
  if (hit !== undefined) return lead + hit + tail;
  for (const [re, j] of SEPS) { const parts = s.split(re); if (parts.length > 1) { const out = parts.map((p) => (AR.test(p) ? one(p) ?? tr0(p) : p)); if (out.some((p, i) => p !== parts[i])) return lead + out.join(j) + tail; } }
  return raw;
}
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);
function textNode(n: Text) { const p = n.parentElement; if (!p || SKIP.has(p.tagName) || p.closest('[data-no-tr],[contenteditable="true"]')) return; const v = n.nodeValue ?? '', t = tr(v); if (t !== v) n.nodeValue = t; }
function element(el: Element) {
  if (el.closest('[data-no-tr]')) return;
  for (const a of ATTRS) { const v = el.getAttribute(a); if (v && AR.test(v)) { const t = tr(v); if (t !== v) el.setAttribute(a, t); } }
  if (el instanceof HTMLInputElement && (el.type === 'button' || el.type === 'submit') && AR.test(el.value)) el.value = tr(el.value);
}
function sweep(root: Node) {
  if (root.nodeType === 3) return textNode(root as Text);
  if (root.nodeType !== 1) return;
  element(root as Element);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) textNode(n as Text); else element(n as Element); }
}
export function startTranslating(d: Dict) {
  dict = d;
  const title = () => { const t = tr(document.title); if (t !== document.title) document.title = t; };
  sweep(document.body); title();
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'characterData') textNode(m.target as Text); else if (m.type === 'attributes') element(m.target as Element); else m.addedNodes.forEach(sweep); } title(); })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  const orig = window.alert; window.alert = (m?: unknown) => orig(typeof m === 'string' ? tr(m) : m);
  const conf = window.confirm; window.confirm = (m?: string) => conf(m ? tr(m) : m);
}
