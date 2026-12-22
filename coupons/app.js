'use strict';
// כתובת מסד הנתונים של Firebase. היא לא סודית: הגישה מוגבלת בחוקים והתוכן מוצפן.
const DB = 'https://test-499ea-default-rtdb.europe-west1.firebasedatabase.app';

const VERSION = 15; // זהה למספר שב־sw.js

const $ = id => document.getElementById(id);
const KEY = 'coupons.v2', OLD_KEY = 'coupons.v1', SYNC_KEY = 'coupons.sync', PREF_KEY = 'coupons.prefs';
// כל הסכומים נשמרים באגורות שלמות.
// קופון: {id, shop, base, until:'YYYY-MM-DD'|'', kind:'code'|'link'|'card', code, link, cvv, arch, trash, mod, del, uses:[{id, at, sum, off}]}
// trash = מתי נמחק (0 = לא נמחק, אפשר לשחזר 30 יום). del = נמחק לתמיד, נשאר רק סימן ריק כדי שהמחיקה תעבור בסנכרון.
// היתרה היא base פחות השימושים, כך ששימושים משני מכשירים מצטרפים ולא דורסים זה את זה.
let coupons = [], currentId = null, storeKey = null, onYes = null, toastTimer;

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const liveUses = c => c.uses.filter(u => !u.off).sort((a, b) => a.at - b.at);
const used = c => liveUses(c).reduce((s, u) => s + u.sum, 0);
const left = c => Math.max(0, c.base - used(c));
const gone = c => c.del || c.trash > 0;
const cur = () => coupons.find(c => c.id === currentId && !gone(c));
const keyOf = shop => shop.toLowerCase().replace(/[\s\-־–"'׳״.]+/g, '');
const touch = c => { c.mod = Math.max(Date.now(), (c.mod || 0) + 1); };

function load() {
  try {
    localStorage.setItem(KEY + '.test', '1'); localStorage.removeItem(KEY + '.test');
    const now = localStorage.getItem(KEY);
    coupons = now ? JSON.parse(now) : JSON.parse(localStorage.getItem(OLD_KEY) || '[]').map(c => ({
      id: c.id, shop: c.shop, base: c.left + c.uses.reduce((s, u) => s + u.sum, 0), until: c.until, code: c.code, mod: 1,
      uses: c.uses.map((u, i) => ({ id: 'v1-' + i, at: u.at, sum: u.sum })),
    }));
    // קודים שנשמרו יחד עם כיתובים של מסך ההוספה
    let fixed = false;
    for (const c of coupons) if (/שמירה|לא חובה/.test(c.code || '') && onlyCode(c.code) !== c.code) { c.code = onlyCode(c.code); touch(c); fixed = true; }
    if (fixed) store();
  } catch { $('nosave').hidden = false; }
}
function store() {
  try { localStorage.setItem(KEY, JSON.stringify(coupons)); $('nosave').hidden = true; }
  catch { $('nosave').hidden = false; }
}
function save() { store(); render(); sync(); }

const money = a => '₪' + (a / 100).toLocaleString('en-US', { minimumFractionDigits: a % 100 ? 2 : 0, maximumFractionDigits: 2 });
const inText = a => `\u2066${money(a)}\u2069`;
function parseMoney(text) {
  let t = text.replace(/[₪\s\u200e\u200f]/g, '');
  t = /,\d{1,2}$/.test(t) && !t.includes('.') ? t.replace(',', '.') : t.replace(/,(?=\d{3})/g, '');
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(t)) return NaN;
  return Math.round(parseFloat(t) * 100);
}
const showDate = d => `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
function daysLeft(until) {
  if (!until) return Infinity;
  const [y, m, d] = until.split('-').map(Number), n = new Date();
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5);
}
const expired = c => daysLeft(c.until) < 0;
// קודם מה שפג בקרוב, ובסוף מה שכבר פג
const rank = c => { const n = daysLeft(c.until); return n < 0 ? 1e9 - n : Math.min(n, 1e8); };
function whenText(c) {
  const n = daysLeft(c.until);
  if (n === Infinity) return ['', ''];
  const [y, m, d] = c.until.split('-').map(Number), date = `${d}.${m}.${y}`;
  if (n < 0) return ['פג התוקף ב־' + date, 'over'];
  if (n === 0) return ['בתוקף רק עד היום', 'soon'];
  if (n === 1) return ['בתוקף עד מחר', 'soon'];
  if (n <= 30) return [`נשארו ${n} ימים`, 'soon'];
  return ['בתוקף עד ' + date, ''];
}
// סכום בלי מה שפג, אלא אם הכול פג
function total(list) {
  const good = list.filter(c => !expired(c));
  return (good.length ? good : list).reduce((s, c) => s + left(c), 0);
}
function make(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// הפוקוס הולך למסך עצמו, אחרת האייפון מצייר מסגרת סביב ״חזרה״
function show(id) { const d = $(id); d.tabIndex = -1; d.showModal(); d.focus({ preventScroll: true }); }
// הודבק טקסט שלם במקום קוד: מוציאים ממנו רק את הקוד. קוד רגיל לא משתנה
function onlyCode(text) {
  const t = text.trim();
  if (!/[א-ת]/.test(t) || !/\s/.test(t)) return t;
  const found = (t.match(/[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*/g) || []).filter(x => /\d/.test(x) && x.length >= 6);
  return found.sort((a, b) => b.length - a.length)[0] || t;
}
// באייפון קרה שכיתובי הטופס נדבקו לערך של שדה. חותכים מהכיתוב הראשון והלאה, בכל שדה, בכל שינוי ולפני שמירה
const FORM_TEXT = /(?:בתוקף עד|קוד הקופון|מספר הכרטיס)?\s*\(לא חובה\)|שמירה\s*שמירה|שמירה והוספת עוד|כמה כסף יש בקופון|מה קיבלת\?|הקישור לקופון|אפשר להדביק את כל ההודעה|לכרטיס מתנה נטען|לחיצה לבחירת תאריך/;
const noSpace = t => t.replace(/\s+/g, '');
// הטקסט שמופיע בטופס אחרי השדה, כמו שהוא נראה על המסך
function textAfter(input) {
  const walk = document.createTreeWalker(input.form, NodeFilter.SHOW_TEXT);
  let out = '', n;
  while ((n = walk.nextNode())) if (input.compareDocumentPosition(n) & 4 && n.parentElement.getClientRects().length) out += n.data;
  return noSpace(out);
}
function cutAfter(input) {
  const v = input.value, after = v.length > 6 ? textAfter(input) : '';
  for (let i = 1; i <= v.length - 6; i++) {
    const tail = noSpace(v.slice(i));
    if (tail.length >= 6 && after.startsWith(tail)) { input.value = v.slice(0, i).trim(); return; }
  }
}
function cleanField(input) {
  cutAfter(input);
  const at = input.value.search(FORM_TEXT);
  if (at >= 0) { input.value = input.value.slice(0, at).trim(); cutAfter(input); }
}
const kindOf = c => c.kind || 'code';
const digits = t => /^\d[\d\s-]*$/.test(t) ? t.replace(/[\s-]/g, '') : t;
// קבוצות של 4, בלי להשאיר ספרה או שתיים לבד בסוף
const showNum = t => /^\d{7,}$/.test(digits(t)) ? digits(t).replace(/(\d{4})(?=\d{3})/g, '$1 ') : t;
// הקישור הראשון בתוך טקסט, גם אם הודבקה הודעה שלמה
function findLink(text) {
  const m = text.match(/https?:\/\/[^\s<>"]+/i) || text.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"]*)?/i);
  if (!m) return '';
  try {
    const u = new URL((/^https?:/i.test(m[0]) ? '' : 'https://') + m[0].replace(/[.,;:!?)\]]+$/, ''));
    return /^https?:$/.test(u.protocol) ? u.href : '';
  } catch { return ''; }
}
const expText = until => until ? until.slice(5, 7) + '/' + until.slice(2, 4) : '';
// תוקף של כרטיס נגמר בסוף החודש. undefined = לא תקין
function expDate(text) {
  if (!text.trim()) return '';
  const m = text.trim().match(/^(0?[1-9]|1[0-2])\s*\/?\s*(\d{2})$/);
  if (!m) return undefined;
  const y = 2000 + +m[2], mo = +m[1];
  return `${y}-${String(mo).padStart(2, '0')}-${new Date(y, mo, 0).getDate()}`;
}
// מקטין טקסט עד שהוא נכנס בשורה אחת; ארוך מדי נשבר לשורות
function fit(el, max, min) {
  if (!el.clientWidth) return;
  el.style.whiteSpace = 'nowrap';
  const range = document.createRange(); range.selectNodeContents(el);
  let size = max;
  const over = () => { el.style.fontSize = size + 'rem'; return range.getBoundingClientRect().width > el.clientWidth - 1; };
  while (over() && size > min) size = Math.max(min, size * .97);
  if (over()) { el.style.whiteSpace = 'normal'; el.style.fontSize = '1.3rem'; }
}
function fitAll() {
  const least = 14 / parseFloat(getComputedStyle(root).fontSize);
  fit($('vCode'), 1.7, least); fit($('yShow'), 1.7, least);
  document.querySelectorAll('#sList .num, #iList .num, #aList .num').forEach(e => fit(e, e.closest('.coupon') ? 1.08 * scale() : 1.15, Math.min(least, scale())));
}

// אותו מספר או אותו קישור, גם אם נכתבו עם רווחים או מקפים אחרים
const sameKey = c => !c.code ? findLink(c.link || '') : (c.code || '').replace(/[\s-]/g, '').toLowerCase();
const twinOf = (data, id) => sameKey(data) && coupons.find(c => !gone(c) && c.id !== id && sameKey(c) === sameKey(data));
const isTwin = c => live().some(x => x.id !== c.id && sameKey(c) && sameKey(x) === sameKey(c));

const COLORS = ['#0a5fb4', '#4f5bb0', '#8a4b08', '#6b3fa0', '#46566e', '#34759c'];
const hue = shop => [...keyOf(shop)].reduce((h, ch) => (h * 31 + ch.codePointAt(0)) >>> 0, 7) % COLORS.length;
const colorOf = shop => COLORS[hue(shop)];
// צבע הכרטיס בעיצוב ״ארנק״ (‎--c ב־style.css). חנויות שונות מקבלות צבעים שונים, עד שהצבעים נגמרים
let tones = new Map();
const toneOf = shop => tones.get(keyOf(shop)) ?? hue(shop);
function setTones(shops) {
  tones = new Map(); const n = COLORS.length, times = Array(n).fill(0);
  for (const k of shops.map(keyOf).sort()) {
    let c = hue(k); const least = Math.min(...times);
    while (times[c] > least) c = (c + 1) % n;
    times[c]++; tones.set(k, c);
  }
}
// מלבן ברשימה. {title, num, mono, note, list, onclick}
function card({ title, num, mono, note, list, onclick }) {
  const li = make('li'), b = make('button', 'coupon'), who = make('span', 'who'), sum = total(list), first = list[0];
  if (mono) { const m = make('span', 'mono', [...title.trim()][0]); m.style.background = colorOf(title); m.setAttribute('aria-hidden', 'true'); b.append(m); }
  who.append(make('span', num ? 'num shop' : 'shop', title));
  const sub = make('span', 'sub'), parts = [];
  if (note) parts.push(make('span', '', note));
  if (sum) {
    const [t, k] = whenText(first);
    if (t) parts.push(make('span', k, t));
    if (k === 'over') b.classList.add('dim');
    if (list.some(isTwin)) parts.push(make('span', 'over', 'מופיע פעמיים'));
  } else { b.classList.add('dim'); parts.push(make('span', '', 'נוצל במלואו')); }
  parts.forEach((p, i) => { if (i) sub.append(' · '); sub.append(p); });
  if (parts.length) who.append(sub);
  b.append(who, make('span', 'money', money(sum)));
  b.dataset.c = toneOf(first.shop);
  b.onclick = onclick;
  li.append(b);
  return li;
}
const title = c => c.code ? showNum(c.code) : c.link ? 'קישור' : 'קופון';
const lastUse = c => liveUses(c).at(-1)?.at || 0;
const usedUp = () => coupons.filter(c => !gone(c) && !c.arch && !left(c)).sort((a, b) => lastUse(b) - lastUse(a));
const archived = () => coupons.filter(c => !gone(c) && c.arch).sort((a, b) => b.mod - a.mod);
const shopCard = c => card({ title: c.shop, mono: true, list: [c], onclick: () => openView(c.id) });
const live = () => coupons.filter(c => !gone(c) && !c.arch && left(c) > 0).sort((a, b) => rank(a) - rank(b) || a.shop.localeCompare(b.shop, 'he') || (a.id < b.id ? -1 : 1));
const inStore = key => live().filter(c => keyOf(c.shop) === key);

function render() {
  const all = live(), groups = new Map(), done = usedUp(), arch = archived();
  for (const c of all) { const k = keyOf(c.shop); groups.has(k) ? groups.get(k).push(c) : groups.set(k, [c]); }
  $('find').hidden = groups.size < 7;
  const want = $('find').hidden ? '' : keyOf($('find').value);
  const shown = [...groups].filter(([k]) => k.includes(want));
  $('noFind').hidden = !all.length || shown.length > 0;
  setTones([...groups.values()].map(g => g[0].shop));
  // בעיצוב ״תלוש״: מה שיפוג ראשון מופיע למעלה
  const next = all.find(c => whenText(c)[1] === 'soon');
  $('next').hidden = !next;
  if (next) {
    const li = card({ title: next.shop, list: [next], onclick: () => openView(next.id) });
    li.querySelector('.sub').prepend('כדאי לנצל · ');
    $('next').replaceChildren(li);
  } else $('next').replaceChildren();
  $('active').replaceChildren(...shown.map(([k, g]) =>
    card({ title: g[0].shop, mono: true, list: g, onclick: () => g.length > 1 ? openStore(k) : openView(g[0].id) })));
  $('done').replaceChildren(...done.map(shopCard));
  $('empty').hidden = all.length > 0;
  $('doneBox').hidden = !done.length;
  $('doneTitle').textContent = `נוצלו (${done.length})`;
  const bin = trashed();
  $('archiveBox').hidden = !arch.length && !bin.length;
  $('openArchive').hidden = !arch.length; $('openTrash').hidden = !bin.length;
  $('trashCount').textContent = bin.length;
  $('archiveCount').textContent = arch.length;
  $('total').firstElementChild.textContent = money(all.filter(c => !expired(c)).reduce((s, c) => s + left(c), 0));
  if ($('archivePage').open) fillArchive();
  if ($('trashPage').open) fillTrash();
  if ($('store').open) fillStore();
  if (currentId && ['view', 'partPage', 'editPage'].some(d => $(d).open)) {
    if (cur()) { if ($('view').open) fillView(); if ($('partPage').open) fillPart(); }
    else { closeAll(); toast('הקופון נמחק'); }
  }
}

$('find').oninput = render;

// מסך החנות: קודם מה שנוצל חלקית, אחר כך לפי מחיר מהגבוה לנמוך, ובסוף מה שפג
function priceGroups(list) {
  const good = list.filter(c => !expired(c)), part = good.filter(used), prices = new Map();
  for (const c of good) if (!used(c)) prices.has(c.base) ? prices.get(c.base).push(c) : prices.set(c.base, [c]);
  return [['בשימוש', part], ...[...prices].sort((a, b) => b[0] - a[0]), ['פג התוקף', list.filter(expired)]].filter(g => g[1].length);
}
// מסגרת: אדום = נשארו עד 7 ימים, כתום = נוצל חלקית, ירוק = מלא
function storeCard(c) {
  const li = card({ title: title(c), num: !!c.code, note: used(c) ? 'מתוך ' + inText(c.base) : '', list: [c], onclick: () => openView(c.id) });
  if (!expired(c)) li.firstElementChild.classList.add(daysLeft(c.until) <= 7 ? 'urgent' : used(c) ? 'part' : 'full');
  return li;
}
function fillStore() {
  const list = inStore(storeKey);
  if (!list.length) return $('store').close();
  $('sShop').textContent = list[0].shop;
  $('sTotal').replaceChildren('יתרה', make('b', 'money', money(total(list))));
  $('sList').replaceChildren(...priceGroups(list).flatMap(([name, group]) => {
    const head = make('li', 'price'), h = make('h3', '', typeof name === 'number' ? undefined : name);
    if (typeof name === 'number') h.append(make('span', 'amount', money(name)));
    head.append(h);
    return [head, ...group.map(storeCard)];
  }));
  fitAll();
}
function fillArchive() {
  const list = archived();
  if (!list.length) return $('archivePage').close();
  $('aList').replaceChildren(...list.map(shopCard));
}
/* נמחקו לאחרונה */
const KEEP_DAYS = 30;
const trashed = () => coupons.filter(c => !c.del && c.trash > 0).sort((a, b) => b.trash - a.trash);
const trashDays = c => Math.max(1, Math.ceil(KEEP_DAYS - (Date.now() - c.trash) / 864e5));
function wipe(c) { Object.assign(c, { del: true, trash: 0, shop: '', code: '', link: '', cvv: '', arch: false, until: '', base: 0, uses: [] }); touch(c); }
// מה שעברו עליו 30 יום נמחק לתמיד
function emptyOld() {
  const old = trashed().filter(c => Date.now() - c.trash > KEEP_DAYS * 864e5);
  old.forEach(wipe);
  if (old.length) store();
}
function fillTrash() {
  const list = trashed();
  if (!list.length) return $('trashPage').close();
  $('tList').replaceChildren(...list.map(c => {
    const li = make('li'), top = make('div', 'gone'), who = make('span', 'who'), mono = make('span', 'mono', [...c.shop.trim()][0]), acts = make('div', 'acts');
    mono.style.background = colorOf(c.shop); mono.setAttribute('aria-hidden', 'true');
    who.append(make('span', 'shop', c.shop));
    if (c.code) who.append(make('span', 'sub num', showNum(c.code)));
    const n = trashDays(c);
    who.append(make('span', 'sub', n === 1 ? 'יימחק לתמיד מחר' : `יימחק לתמיד בעוד ${n} ימים`));
    top.append(mono, who, make('span', 'money', money(left(c))));
    const back = make('button', 'row act', 'שחזור'), kill = make('button', 'row act red', 'מחיקה לתמיד');
    back.setAttribute('aria-label', `שחזור הקופון של ${c.shop}`); kill.setAttribute('aria-label', `מחיקה לתמיד של הקופון של ${c.shop}`);
    // הסנכרון מחליף את האובייקטים, ולכן מחפשים שוב לפי המזהה
    const again = () => trashed().find(x => x.id === c.id);
    back.onclick = () => { const x = again(); if (!x) return; x.trash = 0; touch(x); save(); toast(x.arch ? 'הקופון שוחזר לארכיון' : 'הקופון שוחזר'); };
    kill.onclick = () => ask(`למחוק לתמיד את הקופון של ${c.shop}? אי אפשר יהיה לשחזר אותו.`, 'מחיקה לתמיד', () => { const x = again(); if (x) { wipe(x); save(); toast('הקופון נמחק לתמיד'); } });
    acts.append(back, kill); li.append(top, acts);
    return li;
  }));
}
$('openTrash').onclick = () => { show('trashPage'); fillTrash(); $('trashPage').scrollTop = 0; };
$('openArchive').onclick = () => { show('archivePage'); fillArchive(); };
$('archiveAll').onclick = () => {
  const list = usedUp(), n = list.length;
  ask(n === 1 ? 'להעביר את הקופון שנוצל לארכיון?' : `להעביר ${n} קופונים שנוצלו לארכיון?`, 'העברה לארכיון', () => {
    for (const c of usedUp()) { c.arch = true; touch(c); }
    save(); toast('הועבר לארכיון');
  });
};
function openStore(key) { storeKey = key; show('store'); fillStore(); $('store').scrollTop = 0; }

function fillView() {
  const c = cur(), n = left(c), uses = liveUses(c);
  $('vShop').textContent = c.shop; $('vTicket').dataset.c = toneOf(c.shop);
  $('vLeft').textContent = money(n);
  const [t, k] = n ? whenText(c) : ['', ''];
  $('vWhen').textContent = t; $('vWhen').className = 'when ' + k; $('vWhen').hidden = !t;
  const kind = kindOf(c), link = findLink(c.link || ''), exp = kind === 'card' ? expText(c.until) : '', cvv = kind === 'card' ? c.cvv : '';
  $('vCodeBox').hidden = !(c.code || link || exp || cvv);
  $('vCodeLabel').textContent = !c.code ? 'קופון בקישור' : kind === 'card' ? 'מספר הכרטיס' : 'קוד הקופון';
  $('vCodeLabel').hidden = !link && !c.code;
  $('vCode').hidden = !c.code;
  $('vPair').hidden = !(exp || cvv); $('vExpBox').hidden = !exp; $('vCvvBox').hidden = !cvv;
  $('vExp').textContent = exp; $('vCvv').textContent = cvv || '';
  $('vOpen').hidden = !link; if (link) $('vOpen').href = link; else $('vOpen').removeAttribute('href');
  $('copy').hidden = !(link || c.code);
  $('copy').textContent = $('copy').dataset.label = !c.code ? 'העתקת הקישור' : kind === 'card' ? 'העתקת המספר' : 'העתקת הקוד';
  $('vCode').textContent = showNum(c.code || ''); fitAll();
  $('vActions').hidden = !n || c.arch;
  const canArchive = !n || expired(c);
  $('vArchive').hidden = !(c.arch || canArchive);
  $('archive').hidden = !(c.arch || canArchive);
  $('vArchive').textContent = $('archive').firstElementChild.textContent = c.arch ? 'החזרה מהארכיון' : 'העברה לארכיון';
  $('vUses').hidden = !uses.length;
  $('vUses').querySelector('ul').replaceChildren(...uses.slice().reverse().map(u => {
    const li = make('li'); li.append(make('span', '', showDate(new Date(u.at))), make('b', 'money', money(u.sum))); return li;
  }));
  if (uses.length) $('undo').textContent = `ביטול השימוש האחרון (${inText(uses.at(-1).sum)})`;
}
function menu(open) { $('vMenu').hidden = !open; $('vMore').setAttribute('aria-expanded', open); }
$('vMore').onclick = e => { e.stopPropagation(); menu($('vMenu').hidden); };
$('view').addEventListener('click', () => menu(false));
$('view').addEventListener('cancel', e => { if (!$('vMenu').hidden) { e.preventDefault(); menu(false); } });
$('archive').onclick = $('vArchive').onclick = () => {
  const c = cur();
  c.arch = !c.arch; touch(c); save(); $('view').close();
  toast(c.arch ? 'הועבר לארכיון' : 'הוחזר מהארכיון');
};
function openView(id) { currentId = id; menu(false); show('view'); fillView(); $('view').scrollTop = 0; }

function closeAll(except) { document.querySelectorAll('dialog[open]').forEach(d => d.id !== except && d.close()); }
function toast(t) {
  // דיאלוג פתוח מסתיר את מה שמתחתיו, ולכן ההודעה נכנסת לתוכו
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append($('toast'));
  $('toast').textContent = t; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5000);
}
function ask(q, yes, fn) { $('askQ').textContent = q; $('askYes').textContent = yes; onYes = fn; show('ask'); }
function fail(input, err, text) {
  $(err).textContent = text;
  $(input).setAttribute('aria-invalid', !!text);
  return !!text;
}
async function copy(button, text) {
  button.dataset.label ||= button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'הועתק'; }
  catch { button.textContent = 'לא הצלחנו להעתיק'; }
  setTimeout(() => button.textContent = button.dataset.label, 2500);
}

function use(sum) {
  const c = cur();
  c.uses.push({ id: newId(), at: Date.now(), sum });
  closeAll('store'); save();
  toast(left(c) ? `נשמר. יתרה ב${c.shop}: ${inText(left(c))}` : `הקופון של ${c.shop} נוצל במלואו`);
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('askYes').onclick = () => { $('ask').close(); onYes(); };
$('useAll').onclick = () => ask(`השתמשת בכל ה־${inText(left(cur()))} של ${cur().shop}?`, 'אישור', () => use(left(cur())));
$('undo').onclick = () => {
  const u = liveUses(cur()).at(-1);
  ask(`להחזיר ${inText(u.sum)} לקופון?`, 'כן, להחזיר', () => {
    const now = cur()?.uses.find(x => x.id === u.id);
    if (now) { now.off = true; if (cur().arch) { cur().arch = false; touch(cur()); } save(); $('view').scrollTop = 0; }
  });
};
$('copy').onclick = () => copy($('copy'), !cur().code ? findLink(cur().link) : digits(cur().code));

function fillPart() {
  $('pTitle').replaceChildren(cur().shop + ' · יתרה ', make('span', 'money', money(left(cur()))));
  $('pSum').oninput();
}
$('usePart').onclick = () => {
  $('pSum').value = ''; fillPart();
  show('partPage'); $('pSum').focus();
};
$('pSum').oninput = () => {
  $('pSum').style.width = Math.max(1, $('pSum').value.length) + .3 + 'ch';
  const s = parseMoney($('pSum').value), n = left(cur()), ok = s > 0 && s <= n;
  fail('pSum', 'pErr', s > n ? 'הסכום גדול מהיתרה בקופון' : '');
  $('pAfter').replaceChildren(...(ok ? ['יתרה אחרי השימוש: ', make('b', 'money', money(n - s))] : []));
};
$('partForm').onsubmit = e => {
  e.preventDefault();
  const s = parseMoney($('pSum').value);
  if (fail('pSum', 'pErr', !(s > 0) ? 'צריך לכתוב סכום, למשל 50' : s > left(cur()) ? 'הסכום גדול מהיתרה בקופון' : '')) return $('pSum').focus();
  use(s);
};

const pickedKind = () => document.querySelector('#eKinds input:checked').value;
function setKind(k) {
  document.querySelector(`#eKinds input[value=${k}]`).checked = true;
  $('fCode').hidden = k === 'link'; $('fLink').hidden = k !== 'link';
  $('fExp').hidden = $('fCvv').hidden = k !== 'card'; $('fDate').hidden = k === 'card';
  $('eCodeLabel').textContent = k === 'card' ? 'מספר כרטיס' : 'מספר';
  $('eHint').textContent = k === 'link' ? 'אפשר להדביק הודעה שלמה, והקישור יימצא לבד.' : k === 'card' ? 'לכרטיס מתנה נטען. לא לשמור כאן כרטיס אשראי רגיל.' : 'מספר ותוקף הם לא חובה.';
  $('eCode').inputMode = k === 'card' ? 'numeric' : 'text';
}
$('eKinds').onchange = () => setKind(pickedKind());
// הודבק קישור בשדה של המספר: עוברים לבד לסוג ״קישור״
$('eCode').oninput = () => {
  if (!/https?:\/\//i.test($('eCode').value)) return;
  $('eLink').value = findLink($('eCode').value); $('eCode').value = ''; setKind('link'); $('eLink').focus();
};
$('eExp').oninput = e => {
  const d = $('eExp').value.replace(/\D/g, '').slice(0, 4);
  if (!e.inputType?.startsWith('delete')) $('eExp').value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
  fail('eExp', 'eExpErr', '');
};
$('eCvv').oninput = () => { $('eCvv').value = $('eCvv').value.replace(/\D/g, ''); };

const textFields = ['eShop', 'eSum', 'eCode', 'eLink', 'eExp', 'eCvv'];
$('editForm').addEventListener('input', e => {
  if (!textFields.includes(e.target.id)) return;
  cleanField(e.target);
  if (e.target.id === 'eShop' || e.target.id === 'eSum') fail(e.target.id, e.target.id + 'Err', '');
  if (e.target.id === 'eCode' && e.inputType === 'insertFromPaste' && !/https?:/i.test(e.target.value)) e.target.value = onlyCode(e.target.value);
}, true);

// שורה אחת עם החנות שנבחרה. לחיצה פותחת את כל החנויות
let shopList = [];
function openShops(open) {
  const now = $('eShop').value.trim(), isNew = !$('fShop').hidden;
  $('pickShop').setAttribute('aria-expanded', open);
  $('pickNow').textContent = isNew ? 'חנות חדשה' : now || 'בחירה';
  $('eShops').hidden = !open;
  if (!open) return $('eShops').replaceChildren();
  const row = (id, text, on, pick) => {
    const b = make('button', 'row' + (on ? ' on' : '')); b.type = 'button'; if (id) b.id = id;
    b.append(make('span', '', text)); if (on) b.setAttribute('aria-current', 'true');
    b.onclick = () => { fail('eShop', 'eShopErr', ''); pick(); };
    return b;
  };
  $('eShops').replaceChildren(row('newShop', 'חנות חדשה', false, () => {
    if (!isNew) $('eShop').value = '';
    $('fShop').hidden = false; openShops(false); $('eShop').focus();
  }), ...shopList.map(name => row('', name, !isNew && name === now, () => {
    $('eShop').value = name; $('fShop').hidden = true; openShops(false); $('pickShop').focus({ preventScroll: true });
    if (!$('eSum').value) $('eSum').focus();
  })));
}
$('pickShop').onclick = () => openShops($('eShops').hidden);

function openEdit(c, shop = '', kind = 'code') {
  currentId = c ? c.id : null;
  $('eTitle').textContent = c ? 'עריכת הקופון' : 'קופון חדש';
  $('eShop').value = c?.shop || shop;
  $('eSum').value = c ? left(c) / 100 : '';
  $('eDate').value = c?.until || '';
  $('eCode').value = c?.code || '';
  $('eLink').value = c?.link || '';
  $('eExp').value = c && kindOf(c) === 'card' ? expText(c.until) : '';
  $('eCvv').value = c?.cvv || '';
  setKind(c ? kindOf(c) : kind); fail('eLink', 'eLinkErr', ''); fail('eExp', 'eExpErr', '');
  $('more').hidden = $('importBox').hidden = !!c;
  $('fSum').hidden = !!c && !left(c);
  // חנויות שכבר יש, לפי א״ב. בעריכה ובהוספה מתוך חנות השם כבר ידוע
  shopList = c || shop ? [] : [...new Map(coupons.filter(x => !gone(x)).sort((x, y) => x.mod - y.mod).map(x => [keyOf(x.shop), x.shop])).values()].sort((x, y) => x.localeCompare(y, 'he'));
  $('pickShop').hidden = !shopList.length; $('fShop').hidden = shopList.length > 0;
  openShops(false);
  dateLook(); fail('eShop', 'eShopErr', ''); fail('eSum', 'eSumErr', '');
  if (!$('editPage').open) show('editPage');
  $('editPage').scrollTop = 0;
  if (!c && !shopList.length) $(shop ? 'eSum' : 'eShop').focus();
}
const dateLook = () => $('eDate').parentElement.classList.toggle('none', !$('eDate').value);
$('eDate').oninput = $('eDate').onchange = dateLook;
$('add').onclick = () => openEdit(null);
$('sAdd').onclick = () => openEdit(null, $('sShop').textContent);
$('edit').onclick = () => openEdit(cur());
$('editForm').onsubmit = e => {
  e.preventDefault();
  textFields.forEach(id => cleanField($(id)));
  const c = cur(), shop = $('eShop').value.trim(), usedUp = c && !left(c);
  const sum = usedUp ? 0 : parseMoney($('eSum').value);
  const badShop = fail('eShop', 'eShopErr', shop ? '' : $('fShop').hidden ? 'צריך לבחור חנות' : 'צריך לכתוב את שם החנות');
  const badSum = fail('eSum', 'eSumErr', usedUp || sum > 0 ? '' : 'צריך לכתוב סכום, למשל 100');
  const kind = pickedKind(), url = kind === 'link' ? findLink($('eLink').value) : '';
  const until = kind === 'card' ? expDate($('eExp').value) : $('eDate').value;
  const badLink = fail('eLink', 'eLinkErr', kind === 'link' && !url ? 'לא מצאנו כאן קישור. צריך להדביק אותו מההודעה' : '');
  const badExp = fail('eExp', 'eExpErr', until === undefined ? 'צריך לכתוב חודש ושנה, למשל 08/27' : '');
  const bad = badShop ? 'eShop' : badSum ? 'eSum' : badLink ? 'eLink' : badExp ? 'eExp' : '';
  if (bad) return $(bad === 'eShop' && $('fShop').hidden ? 'pickShop' : bad).focus();
  const data = { shop, until, kind, link: kind === 'link' ? url : c?.link || '', code: kind === 'link' ? '' : $('eCode').value.trim(), cvv: kind === 'card' ? $('eCvv').value : '' };
  const twin = twinOf(data, c?.id), more = e.submitter?.value === 'more';
  const keep = () => keepCoupon(c && cur(), data, sum, more);
  if (!twin || (c && sameKey(c) === sameKey(data))) return keep();
  ask(`${kind === 'link' ? 'הקישור' : 'המספר'} הזה כבר ברשימה: ${twin.shop}, ${twin.arch ? 'בארכיון' : left(twin) ? 'יתרה ' + inText(left(twin)) : 'נוצל במלואו'}. לשמור עוד אחד?`, 'לשמור בכל זאת', keep);
};
function keepCoupon(c, data, sum, more) {
  const { shop, until, kind } = data, usedUp = c && !left(c);
  if (c) { Object.assign(c, data); if (!usedUp) c.base = sum + used(c); touch(c); }
  else { const n = { id: newId(), base: sum, uses: [], ...data }; touch(n); coupons.push(n); }
  navigator.storage?.persist?.().catch(() => {});
  if (more) {
    save(); openEdit(null, shop, kind); if (kind !== 'card') $('eDate').value = until; dateLook();
    return toast(`נשמר. עכשיו הקופון הבא של ${shop}`);
  }
  closeAll('store'); save(); toast('הקופון נשמר');
}
$('del').onclick = () => ask(`למחוק את הקופון של ${cur().shop}? אפשר לשחזר אותו במשך ${KEEP_DAYS} יום.`, 'מחיקה', () => {
  const c = cur();
  if (c) { c.trash = Date.now(); touch(c); }
  closeAll('store'); save(); toast('הועבר ל״נמחקו לאחרונה״');
});

/* ---------- קופונים מתוך הודעה ---------- */
let found = [];
function importStep(n) { $('iStep1').hidden = n !== 1; $('iStep2').hidden = n !== 2; $('importPage').scrollTop = 0; }
function openImport(text = '') {
  $('iText').value = text; fail('iText', 'iErr', ''); importStep(1);
  if (!$('importPage').open) show('importPage');
  if (text) readMessage();
}
function readMessage() {
  const text = $('iText').value;
  if (!text.trim()) return fail('iText', 'iErr', 'קודם מדביקים כאן את ההודעה');
  const { items, said } = parseMessage(text, [...new Set(live().map(c => c.shop))]);
  if (!items.length) return fail('iText', 'iErr', 'לא מצאנו קופון בהודעה הזאת. אפשר לחזור ולהוסיף אותו ידנית');
  fail('iText', 'iErr', '');
  found = items.map((it, i) => {
    const twin = twinOf(it) || items.slice(0, i).some(x => sameKey(it) && sameKey(x) === sameKey(it));
    return { ...it, twin: !!twin, on: !twin };
  });
  const n = found.length;
  $('iSummary').textContent = (n === 1 ? 'מצאנו קופון אחד.' : `מצאנו ${n} קופונים.`) +
    (said && said !== n ? ` בהודעה כתוב שיש ${said}, אז כדאי לבדוק מולה.` : '') + ' כדאי לבדוק שהפרטים נכונים לפני ששומרים.';
  $('iList').replaceChildren(...found.map(foundCard));
  countFound(); importStep(2); fitAll();
}
function foundCard(it, i) {
  const li = make('li'), h = make('h3', '', `קופון ${i + 1}`), body = make('div', 'body'), b = make('button', 'row act');
  if (it.twin) h.append(make('span', 'over', 'כבר ברשימה'));
  const field = (id, label, value, attrs) => {
    const f = make('div', 'row'), l = make('label', '', label), input = make('input'), err = make('p', 'err'), out = document.createDocumentFragment();
    input.id = id + i; l.htmlFor = input.id; input.value = value; err.id = input.id + 'Err'; err.setAttribute('role', 'alert');
    input.autocomplete = 'off'; input.setAttribute('aria-describedby', err.id);
    for (const k in attrs) input.setAttribute(k, attrs[k]);
    if (id === 'iSum') { const w = make('div', 'sum'); w.append(input); f.append(l, w); } else f.append(l, input);
    out.append(f, err);
    return out;
  };
  const facts = make('div', 'facts'), exp = whenText(it)[0];
  if (it.code) facts.append(make('span', 'num', showNum(it.code)));
  if (it.link) { const u = make('span', '', 'קישור: '); u.append(make('b', '', new URL(it.link).hostname)); facts.append(u); }
  if (it.near) facts.append(make('p', 'err', `ליד המספר היו עוד ספרות: \u2066${it.near}\u2069. כדאי להשוות להודעה`));
  const more = [it.cvv && 'CVV / קוד סודי: ' + it.cvv, exp || 'בלי תוקף'].filter(Boolean).join(' · ');
  facts.append(make('div', '', more));
  body.append(facts, field('iShop', 'חנות', it.shop, { maxlength: 60, placeholder: 'שם החנות' }), field('iSum', 'יתרה', it.sum ? it.sum / 100 : '', { inputmode: 'decimal', placeholder: '0' }));
  b.type = 'button';
  const look = () => { li.classList.toggle('off', !it.on); b.textContent = it.on ? 'לא להוסיף את זה' : 'להוסיף גם את זה'; };
  b.onclick = () => { it.on = !it.on; look(); countFound(); fitAll(); };
  look(); li.append(h, body, b);
  return li;
}
function countFound() {
  const n = found.filter(x => x.on).length;
  $('iSave').disabled = !n;
  $('iSave').textContent = !n ? 'לא נבחרו קופונים' : n === 1 ? 'הוספת קופון אחד' : `הוספת ${n} קופונים`;
}
$('openImport').onclick = () => { $('editPage').close(); openImport(); };
$('iBack').onclick = () => $('iStep2').hidden ? $('importPage').close() : importStep(1);
$('iRead').onclick = readMessage;
$('iPaste').onclick = async () => {
  let t = ''; try { t = await navigator.clipboard.readText(); } catch {}
  if (!t.trim()) { fail('iText', 'iErr', 'לא הצלחנו להדביק. לוחצים לחיצה ארוכה בתיבה ובוחרים ״הדבקה״'); return $('iText').focus(); }
  $('iText').value = t; readMessage();
};
$('iStep2').onsubmit = e => {
  e.preventDefault();
  let bad = null;
  const add = [];
  found.forEach((it, i) => {
    if (!it.on) return;
    const shop = $('iShop' + i).value.trim(), sum = parseMoney($('iSum' + i).value);
    if (fail('iShop' + i, `iShop${i}Err`, shop ? '' : 'צריך לכתוב את שם החנות')) bad ||= $('iShop' + i);
    if (fail('iSum' + i, `iSum${i}Err`, sum > 0 ? '' : 'צריך לכתוב סכום, למשל 100')) bad ||= $('iSum' + i);
    const c = { id: newId(), shop, base: sum, uses: [], until: it.until, kind: it.kind, code: it.code, link: it.link, cvv: it.cvv };
    touch(c); add.push(c);
  });
  if (bad) return bad.focus();
  coupons.push(...add); closeAll('store'); save();
  toast(add.length === 1 ? 'הקופון נשמר' : `נשמרו ${add.length} קופונים`);
  navigator.storage?.persist?.().catch(() => {});
};
// הודבקה הודעה עם כמה קופונים בשדה רגיל: עוברים לבד למסך הזיהוי
for (const id of ['eCode', 'eLink', 'eShop']) $(id).onpaste = e => {
  const t = e.clipboardData?.getData('text') || '';
  if (!cur() && parseMessage(t).items.length > 1) { e.preventDefault(); $('editPage').close(); return openImport(t); }
  if (id === 'eCode' && !/https?:/i.test(t) && onlyCode(t) !== t.trim()) { e.preventDefault(); $('eCode').value = onlyCode(t); }
};

/* ---------- סנכרון ----------
   כל הרשימה נשמרת בענן כגוש אחד מוצפן. מקוד הסנכרון נגזרים גם המקום בענן וגם מפתח
   ההצפנה, והקוד עצמו לא נשלח. מספר הגרסה v נאכף בחוקי המסד: כתיבה על גרסה ישנה נדחית. */
const ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const cleanCode = t => t.toUpperCase().replace(/[^0-9A-Z]/g, '');
const showCode = c => c.replace(/(.{4})(?=.)/g, '$1 ');
let link = null, stream = null, busy = null, again = false;

async function derive(code) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('coupon-diary-sync'), iterations: 200000 }, raw, 384));
  return {
    code, url: `${DB}/l/${[...bits.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('')}.json`,
    key: await crypto.subtle.importKey('raw', bits.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}
async function seal(l, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, l.key, new TextEncoder().encode(text)));
  let out = ''; for (const b of [...iv, ...box]) out += String.fromCharCode(b);
  return btoa(out);
}
async function unseal(l, data) {
  const all = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, l.key, all.slice(12))));
}

const tidy = list => list.map(c => ({
  id: c.id, shop: c.shop, base: c.base, until: c.until || '', kind: kindOf(c), code: c.code || '', link: c.link || '', cvv: c.cvv || '', arch: !!c.arch, trash: c.trash || 0, mod: c.mod, del: !!c.del,
  uses: c.uses.map(u => ({ id: u.id, at: u.at, sum: u.sum, off: !!u.off })).sort((a, b) => a.id < b.id ? -1 : 1),
})).sort((a, b) => a.id < b.id ? -1 : 1);
function merge(a, b) {
  const out = new Map(tidy(a).map(c => [c.id, c]));
  for (const c of tidy(b)) {
    const m = out.get(c.id);
    if (!m) { out.set(c.id, c); continue; }
    const newer = c.mod > m.mod || (c.mod === m.mod && JSON.stringify(c) > JSON.stringify(m)) ? c : m;
    if (m.del !== c.del) { out.set(c.id, m.del ? m : c); continue; } // מחיקה תמיד מנצחת
    if (m.del) { out.set(c.id, newer); continue; }
    const uses = new Map(m.uses.map(u => [u.id, u]));
    for (const u of c.uses) uses.set(u.id, { ...u, off: u.off || !!uses.get(u.id)?.off });
    out.set(c.id, { ...newer, uses: [...uses.values()] });
  }
  return tidy([...out.values()]);
}

async function getRemote(l) {
  const res = await fetch(l.url, { cache: 'no-store', signal: AbortSignal.timeout?.(15000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
async function exchange(l) {
  for (let i = 0; i < 6; i++) {
    const remote = await getRemote(l), theirs = remote ? await unseal(l, remote.d) : [];
    if (link !== l) return;
    const before = JSON.stringify(tidy(coupons)), merged = merge(coupons, theirs), text = JSON.stringify(merged);
    if (text !== before) { coupons = merged; store(); render(); }
    if (remote && text === JSON.stringify(tidy(theirs))) return;
    const res = await fetch(l.url, { method: 'PUT', body: JSON.stringify({ v: (remote?.v || 0) + 1, d: await seal(l, text) }), signal: AbortSignal.timeout?.(15000) });
    if (res.ok) return;
    if (res.status !== 401) throw new Error('HTTP ' + res.status);
    // מכשיר אחר כתב בינתיים: קוראים שוב, ממזגים ומנסים שוב
    await new Promise(r => setTimeout(r, 100 + Math.random() * 400));
  }
  throw new Error('conflict');
}
function syncText(long, short = long) { $('syncState').textContent = long; $('topSync').textContent = short; }
function sync() {
  if (!link) return Promise.resolve();
  if (busy) { again = true; return busy; }
  const l = link;
  return busy = (async () => {
    try {
      do { again = false; await exchange(l); } while (again && link === l);
      if (link === l) syncText('מסונכרן');
    } catch {
      if (link === l) syncText('נשמר במכשיר הזה. יסתנכרן כשיהיה חיבור.', 'לא מקוון');
    } finally { busy = null; }
    if (link && link !== l) sync();
  })();
}
function listen() {
  stream?.close(); stream = null;
  if (!link || document.hidden) return;
  stream = new EventSource(link.url);
  stream.addEventListener('put', () => sync());
}
function setLink(l) {
  link = l;
  try { l ? localStorage.setItem(SYNC_KEY, l.code) : localStorage.removeItem(SYNC_KEY); } catch {}
  syncText(l ? 'מסתנכרן…' : ''); $('syncOn').textContent = l ? 'פועל' : 'כבוי';
  $('yOff').hidden = !!l; $('yOn').hidden = !l;
  $('yShow').textContent = l ? showCode(l.code) : ''; fitAll();
  listen();
  return sync();
}
async function join(code) {
  code = cleanCode(code);
  if (code.length !== 16) return 'בקוד צריכים להיות 16 תווים';
  try {
    const l = await derive(code), remote = await getRemote(l);
    if (!remote) return 'לא מצאנו רשימה עם הקוד הזה. כדאי לבדוק שהוא הועתק נכון';
    await unseal(l, remote.d);
    await setLink(l);
    return '';
  } catch { return 'אין חיבור כרגע. כדאי לנסות שוב בעוד רגע'; }
}
$('openSync').onclick = () => { fail('yCode', 'yErr', ''); $('yCode').value = ''; show('syncPage'); fitAll(); };
$('yStart').onclick = async () => {
  $('yStart').disabled = true;
  await setLink(await derive([...crypto.getRandomValues(new Uint8Array(16))].map(b => ABC[b % 32]).join('')));
  $('yStart').disabled = false;
};
$('yForm').onsubmit = async e => {
  e.preventDefault();
  const b = $('yForm').querySelector('button'); b.disabled = true;
  if (!fail('yCode', 'yErr', await join($('yCode').value))) toast('המכשירים מחוברים');
  b.disabled = false;
};
$('yCopy').onclick = () => copy($('yCopy'), showCode(link.code));
$('yLink').onclick = () => copy($('yLink'), location.href.split('#')[0] + '#sync=' + link.code);
$('yStop').onclick = () => ask('לנתק את המכשיר הזה? הקופונים יישארו בו, אבל לא יתעדכנו יותר.', 'כן, לנתק', () => setLink(null));

async function startSync() {
  $('syncBox').hidden = !DB;
  if (!DB) return;
  let saved = null; try { saved = localStorage.getItem(SYNC_KEY); } catch {}
  await setLink(saved ? await derive(saved) : null);
  const invite = cleanCode(location.hash.match(/^#sync=(.+)/)?.[1] || '');
  if (!invite) return;
  history.replaceState(null, '', location.pathname);
  if (invite !== saved) ask('לחבר את המכשיר הזה לרשימת הקופונים המשותפת?', 'כן, לחבר', async () => toast(await join(invite) || 'המכשירים מחוברים'));
}
addEventListener('online', () => { listen(); sync(); });
setInterval(() => { if (!document.hidden && link) { if (stream?.readyState === 2) listen(); sync(); } }, 60000);

/* ---------- הגדרות וגיבוי ---------- */
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); } catch {}
const setPref = (k, v) => { prefs[k] = v; try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {} };
const SCALES = [.72, .86, 1, 1.2, 1.45];
function scale() { return SCALES[prefs.size] || 1; }
function applySize() { document.documentElement.style.setProperty('--k', scale()); fitAll(); }
$('size').oninput = () => { setPref('size', +$('size').value); applySize(); };
$('looks').onchange = e => { setPref('look', setLook(e.target.value)); fitAll(); };
function fontNote() { $('fontNow').textContent = FONTS[document.documentElement.dataset.font] || 'מקורי'; }
$('fonts').onchange = e => { setPref('font', setFont(e.target.value)); fontNote(); fitAll(); };
$('openFonts').onclick = () => {
  $('fonts').querySelector(`[value="${document.documentElement.dataset.font || ''}"]`).checked = true;
  show('fontPage'); $('fontPage').scrollTop = 0;
};
function backupNote() { $('lastBackup').textContent = prefs.backupAt ? 'גיבוי אחרון: ' + showDate(new Date(prefs.backupAt)) : 'עוד לא נשמר גיבוי.'; }
$('openSettings').onclick = () => {
  $('looks').querySelector(`[value=${document.documentElement.dataset.look}]`).checked = true;
  $('size').value = prefs.size ?? 2;
  const demo = { id: '', shop: 'חנות לדוגמה', base: 15000, uses: [], until: '' };
  $('sizeDemo').replaceChildren(card({ title: demo.shop, mono: true, list: [demo], onclick: null }));
  backupNote(); fontNote(); show('settings'); $('settings').scrollTop = 0;
};

const b64 = bytes => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const unb64 = t => Uint8Array.from(atob(t), ch => ch.charCodeAt(0));
async function passKey(pass, salt) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// קובץ גיבוי עלול להיות פגום או זר: לוקחים ממנו רק מה שבנוי נכון
function readBackup(list) {
  if (!Array.isArray(list)) throw new Error('format');
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '', int = v => Number.isSafeInteger(v) && v >= 0;
  return tidy(list.filter(c => c && !c.del && str(c.id, 80) && str(c.shop, 60) && int(c.base) && Array.isArray(c.uses)).map(c => ({
    id: str(c.id, 80), shop: str(c.shop, 60), base: c.base, until: /^\d{4}-\d\d-\d\d$/.test(c.until) ? c.until : '',
    kind: ['code', 'link', 'card'].includes(c.kind) ? c.kind : 'code', code: str(c.code, 300), link: findLink(str(c.link, 2000)), cvv: str(c.cvv, 8),
    arch: c.arch === true, mod: int(c.mod) ? c.mod : 1,
    uses: c.uses.filter(u => u && str(u.id, 80) && int(u.at) && int(u.sum)).map(u => ({ id: str(u.id, 80), at: u.at, sum: u.sum, off: u.off === true })),
  })));
}
// מה חסר כאן. קופון שנמחק חוזר עם מזהה קבוע חדש, כדי ששחזור כפול לא יכפיל אותו
function missing(list) {
  const mine = new Map(coupons.map(c => [c.id, c])), out = [];
  for (const c of list) {
    let id = c.id;
    while (mine.get(id)?.del) id += 'r';
    if (!mine.has(id) || mine.get(id).trash) out.push({ ...c, id });
  }
  return out;
}
function restore(list) {
  const add = missing(list);
  if (!add.length) return ask(list.length ? 'כל הקופונים שבגיבוי כבר נמצאים כאן.' : 'אין קופונים בגיבוי הזה.', 'הבנתי', () => {});
  ask(`בגיבוי ${list.length} קופונים, ומתוכם ${add.length} חסרים כאן. להוסיף אותם? קופונים שכבר נמצאים כאן לא ישתנו.`, 'שחזור', () => {
    const now = missing(list);
    for (const c of now) {
      const here = coupons.find(x => x.id === c.id); // נמצא ב״נמחקו לאחרונה״
      if (here) { here.trash = 0; touch(here); } else { touch(c); coupons.push(c); }
    }
    closeAll(); save(); toast(now.length === 1 ? 'שוחזר קופון אחד' : `שוחזרו ${now.length} קופונים`);
  });
}
let sealed = null; // גיבוי מוצפן שמחכה לסיסמה
function openBackup(box) {
  sealed = box;
  $('bTitle').textContent = box ? 'שחזור מגיבוי' : 'שמירת גיבוי';
  $('bLead').textContent = box ? 'הגיבוי הזה מוגן בסיסמה.' : 'נוצר קובץ עם כל הקופונים. אפשר לשמור אותו ב״קבצים״ או לשלוח לעצמך.';
  $('bFoot').textContent = box ? '' : 'לא חובה, אבל בלי סיסמה כל מי שיש לו את הקובץ יכול לראות את הקופונים. סיסמה שנשכחה אי אפשר לשחזר.';
  $('bGo').textContent = box ? 'פתיחת הגיבוי' : 'שמירת הגיבוי';
  $('bPass').value = ''; fail('bPass', 'bErr', ''); show('backupPage');
}
async function saveBackup(pass) {
  const list = tidy(coupons.filter(c => !gone(c))), out = { app: 'coupons', v: 1, at: Date.now() };
  if (pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await passKey(pass, salt), new TextEncoder().encode(JSON.stringify(list)));
    out.box = { salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(box)) };
  } else out.coupons = list;
  const d = new Date(), name = `coupons-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}.json`;
  const file = new File([JSON.stringify(out)], name, { type: 'application/json' });
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
  else {
    const a = make('a'), url = URL.createObjectURL(file);
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  setPref('backupAt', Date.now()); backupNote();
}
$('openBackup').onclick = () => coupons.some(c => !gone(c)) ? openBackup(null) : toast('אין עדיין קופונים לגבות');
$('openRestore').onclick = () => { $('file').value = ''; $('file').click(); };
$('file').onchange = async () => {
  const f = $('file').files[0];
  if (!f) return;
  try {
    if (f.size > 5e6) throw new Error('size');
    const d = JSON.parse(await f.text());
    if (d?.app !== 'coupons') throw new Error('format');
    if (d.box) openBackup(d.box); else restore(readBackup(d.coupons));
  } catch { toast('הקובץ הזה הוא לא גיבוי של האפליקציה'); }
};
$('backupForm').onsubmit = async e => {
  e.preventDefault();
  const pass = $('bPass').value, box = sealed;
  fail('bPass', 'bErr', ''); $('bGo').disabled = true;
  try {
    if (!box) { await saveBackup(pass); $('backupPage').close(); toast('הגיבוי מוכן'); return; }
    let list;
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, await passKey(pass, unb64(box.salt)), unb64(box.data));
      list = readBackup(JSON.parse(new TextDecoder().decode(plain)));
    } catch { return fail('bPass', 'bErr', 'הסיסמה לא נכונה, או שהקובץ פגום'); }
    $('backupPage').close(); restore(list);
  } catch (err) {
    if (err?.name !== 'AbortError') fail('bPass', 'bErr', 'לא הצלחנו לשמור את הגיבוי. כדאי לנסות שוב');
  } finally { $('bGo').disabled = false; }
};

/* ---------- הפעלה ---------- */
// טקסט ענק בהגדרות הטלפון: מגדילים, אבל לא עד שהמסך נשבר
const root = document.documentElement;
function capText() { root.style.fontSize = ''; if (parseFloat(getComputedStyle(root).fontSize) > 25) root.style.fontSize = '25px'; }
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
$('install').hidden = !(/iPhone|iPad/.test(navigator.userAgent) && !standalone);
let worker = null, stale = false;
$('ver').textContent = 'גרסה ' + VERSION;
// גרסה חדשה הותקנה: נטענת מיד, או בחזרה הבאה לאפליקציה אם באמצע הקלדה
function refresh() { if (stale && !['editPage', 'importPage', 'partPage', 'syncPage', 'backupPage', 'ask'].some(d => $(d).open)) location.reload(); }
document.addEventListener('visibilitychange', () => {
  listen();
  if (document.hidden) return;
  refresh(); capText(); emptyOld(); render(); sync(); worker?.update().catch(() => {});
});
capText(); load(); emptyOld(); applySize(); render(); startSync();
addEventListener('resize', fitAll); document.fonts?.ready.then(fitAll); document.fonts?.addEventListener('loadingdone', fitAll);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => worker = r, () => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { stale = true; refresh(); } });
}
