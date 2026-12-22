'use strict';
// כתובת מסד הנתונים של Firebase. היא לא סודית: הגישה מוגבלת בחוקים והתוכן מוצפן.
const DB = 'https://test-499ea-default-rtdb.europe-west1.firebasedatabase.app';

const VERSION = 7; // זהה למספר שב־sw.js

const $ = id => document.getElementById(id);
const KEY = 'coupons.v2', OLD_KEY = 'coupons.v1', SYNC_KEY = 'coupons.sync';
// כל הסכומים נשמרים באגורות שלמות.
// קופון: {id, shop, base, until:'YYYY-MM-DD'|'', kind:'code'|'link'|'card', code, link, cvv, mod, del, uses:[{id, at, sum, off}]}
// היתרה היא base פחות השימושים, כך ששימושים משני מכשירים מצטרפים ולא דורסים זה את זה.
let coupons = [], currentId = null, storeKey = null, onYes = null, toastTimer;

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const liveUses = c => c.uses.filter(u => !u.off).sort((a, b) => a.at - b.at);
const used = c => liveUses(c).reduce((s, u) => s + u.sum, 0);
const left = c => Math.max(0, c.base - used(c));
const cur = () => coupons.find(c => c.id === currentId && !c.del);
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
function cleanField(input) {
  const at = input.value.search(FORM_TEXT);
  if (at >= 0) input.value = input.value.slice(0, at).trim();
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
  fit($('vCode'), 1.9, least); fit($('yShow'), 1.9, least);
  document.querySelectorAll('#sList .num, #iList .num').forEach(e => fit(e, 1.3, least));
}

// אותו מספר או אותו קישור, גם אם נכתבו עם רווחים או מקפים אחרים
const sameKey = c => !c.code ? findLink(c.link || '') : (c.code || '').replace(/[\s-]/g, '').toLowerCase();
const twinOf = (data, id) => sameKey(data) && coupons.find(c => !c.del && c.id !== id && sameKey(c) === sameKey(data));
const isTwin = c => live().some(x => x.id !== c.id && sameKey(c) && sameKey(x) === sameKey(c));

function card(title, count, first, sum, onclick, num) {
  const li = make('li'), b = make('button', 'coupon'), who = make('span', 'who'), stub = make('span', 'left');
  who.append(make('span', num ? 'shop num' : 'shop', title));
  if (count > 1) who.append(make('span', 'when', `${count} קופונים`));
  if (sum) {
    const [t, k] = whenText(first);
    if (t) who.append(make('span', 'when ' + k, count > 1 && k === 'soon' ? 'הקרוב: ' + t : t));
    if (k === 'over') b.classList.add('expired');
    stub.append(make('small', '', count > 1 ? 'נשאר ביחד' : 'נשאר'));
    if (count > 1 ? inStore(keyOf(first.shop)).some(isTwin) : isTwin(first)) who.append(make('span', 'when over', 'מופיע פעמיים'));
  } else b.classList.add('done');
  const m = money(sum);
  stub.append(make('span', 'money' + (m.length > 6 ? ' long' : ''), sum ? m : 'נגמר'));
  b.append(who, stub);
  b.onclick = onclick;
  li.append(b);
  return li;
}
const live = () => coupons.filter(c => !c.del && left(c) > 0).sort((a, b) => rank(a) - rank(b) || a.shop.localeCompare(b.shop, 'he') || (a.id < b.id ? -1 : 1));
const inStore = key => live().filter(c => keyOf(c.shop) === key);

function render() {
  const all = live(), groups = new Map();
  for (const c of all) { const k = keyOf(c.shop); groups.has(k) ? groups.get(k).push(c) : groups.set(k, [c]); }
  const lastUse = c => liveUses(c).at(-1)?.at || 0;
  const done = coupons.filter(c => !c.del && !left(c)).sort((a, b) => lastUse(b) - lastUse(a));
  $('find').hidden = groups.size < 7;
  const want = $('find').hidden ? '' : keyOf($('find').value);
  const shown = [...groups].filter(([k]) => k.includes(want));
  $('noFind').hidden = !all.length || shown.length > 0;
  $('active').replaceChildren(...shown.map(([k, g]) =>
    card(g[0].shop, g.length, g[0], total(g), () => g.length > 1 ? openStore(k) : openView(g[0].id))));
  $('done').replaceChildren(...done.map(c => card(c.shop, 1, c, 0, () => openView(c.id))));
  $('empty').hidden = all.length > 0;
  $('doneBox').hidden = !done.length;
  $('doneBox').firstElementChild.textContent = `קופונים שנגמרו (${done.length})`;
  $('total').hidden = !all.length;
  $('total').replaceChildren('נשאר לך בסך הכול ', make('b', 'money', money(all.filter(c => !expired(c)).reduce((s, c) => s + left(c), 0))));
  if ($('store').open) fillStore();
  if (currentId && ['view', 'partPage', 'editPage'].some(d => $(d).open)) {
    if (cur()) { if ($('view').open) fillView(); if ($('partPage').open) fillPart(); }
    else { closeAll(); toast('הקופון נמחק'); }
  }
}

$('find').oninput = render;

function fillStore() {
  const list = inStore(storeKey);
  if (!list.length) return $('store').close();
  $('sShop').textContent = list[0].shop;
  $('sTotal').replaceChildren(list.length > 1 ? `${list.length} קופונים, נשאר ביחד ` : 'נשאר ', make('b', 'money', money(total(list))));
  $('sList').replaceChildren(...list.map(c => card(c.code ? showNum(c.code) : c.link ? 'קישור' : 'קופון', 1, c, left(c), () => openView(c.id), !!c.code)));
  fitAll();
}
function openStore(key) { storeKey = key; show('store'); fillStore(); $('store').scrollTop = 0; }

function fillView() {
  const c = cur(), n = left(c), uses = liveUses(c);
  $('vShop').textContent = c.shop;
  $('vLabel').textContent = n ? 'נשאר בקופון' : 'הקופון נגמר';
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
  $('vActions').hidden = !n;
  $('vUses').hidden = !uses.length;
  $('vUses').querySelector('ul').replaceChildren(...uses.slice().reverse().map(u => {
    const li = make('li'); li.append(make('span', '', showDate(new Date(u.at))), make('b', 'money', money(u.sum))); return li;
  }));
  if (uses.length) $('undo').textContent = `טעות? החזרת ${inText(uses.at(-1).sum)} לקופון`;
}
function openView(id) { currentId = id; show('view'); fillView(); $('view').scrollTop = 0; }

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
  toast(left(c) ? `נשמר. בקופון של ${c.shop} נשארו ${inText(left(c))}` : `נשמר. הקופון של ${c.shop} נגמר`);
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('askYes').onclick = () => { $('ask').close(); onYes(); };
$('useAll').onclick = () => ask(`השתמשת בכל ה־${inText(left(cur()))} של ${cur().shop}?`, 'כן, השתמשתי בהכול', () => use(left(cur())));
$('undo').onclick = () => {
  const u = liveUses(cur()).at(-1);
  ask(`להחזיר ${inText(u.sum)} לקופון?`, 'כן, להחזיר', () => {
    const now = cur()?.uses.find(x => x.id === u.id);
    if (now) { now.off = true; save(); $('view').scrollTop = 0; }
  });
};
$('copy').onclick = () => copy($('copy'), !cur().code ? findLink(cur().link) : digits(cur().code));

function fillPart() {
  $('pTitle').replaceChildren(cur().shop + ': נשארו ', make('span', 'money', money(left(cur()))));
  $('pSum').oninput();
}
$('usePart').onclick = () => {
  $('pSum').value = ''; fillPart();
  show('partPage'); $('pSum').focus();
};
$('pSum').oninput = () => {
  const s = parseMoney($('pSum').value), n = left(cur()), ok = s > 0 && s <= n;
  fail('pSum', 'pErr', s > n ? 'זה יותר ממה שנשאר בקופון' : '');
  $('pAfter').replaceChildren(...(ok ? ['אחרי זה יישארו ', make('b', 'money', money(n - s))] : []));
};
$('partForm').onsubmit = e => {
  e.preventDefault();
  const s = parseMoney($('pSum').value);
  if (fail('pSum', 'pErr', !(s > 0) ? 'צריך לכתוב סכום, למשל 50' : s > left(cur()) ? 'זה יותר ממה שנשאר בקופון' : '')) return $('pSum').focus();
  use(s);
};

const pickedKind = () => document.querySelector('#eKinds input:checked').value;
function setKind(k) {
  document.querySelector(`#eKinds input[value=${k}]`).checked = true;
  $('fCode').hidden = k === 'link'; $('fLink').hidden = k !== 'link';
  $('fCard').hidden = k !== 'card'; $('fDate').hidden = k === 'card';
  $('eCodeLabel').textContent = k === 'card' ? 'מספר הכרטיס' : 'קוד הקופון';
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
  if (e.target.id === 'eCode' && e.inputType === 'insertFromPaste' && !/https?:/i.test(e.target.value)) e.target.value = onlyCode(e.target.value);
}, true);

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
  $('del').hidden = !c; $('more').hidden = $('openImport').hidden = !!c;
  $('eSum').closest('.field').hidden = !!c && !left(c);
  const shops = c || shop ? [] : [...new Map(live().reverse().map(x => [keyOf(x.shop), x.shop])).values()].reverse().slice(0, 6);
  $('eShops').hidden = !shops.length;
  $('eShops').replaceChildren(...shops.map(name => {
    const b = make('button', '', name); b.type = 'button';
    b.onclick = () => { $('eShop').value = name; fail('eShop', 'eShopErr', ''); $('eSum').focus(); };
    return b;
  }));
  dateLook(); fail('eShop', 'eShopErr', ''); fail('eSum', 'eSumErr', '');
  if (!$('editPage').open) show('editPage');
  $('editPage').scrollTop = 0;
  if (!c) $(shop ? 'eSum' : 'eShop').focus();
}
const dateLook = () => $('eDate').parentElement.classList.toggle('none', !$('eDate').value);
$('eDate').oninput = $('eDate').onchange = dateLook;
$('add').onclick = () => openEdit(null);
$('sAdd').onclick = () => openEdit(null, $('sShop').textContent);
$('vAdd').onclick = () => { const shop = cur().shop; $('view').close(); openEdit(null, shop); };
$('edit').onclick = () => openEdit(cur());
$('editForm').onsubmit = e => {
  e.preventDefault();
  textFields.forEach(id => cleanField($(id)));
  const c = cur(), shop = $('eShop').value.trim(), usedUp = c && !left(c);
  const sum = usedUp ? 0 : parseMoney($('eSum').value);
  const badShop = fail('eShop', 'eShopErr', shop ? '' : 'צריך לכתוב את שם החנות');
  const badSum = fail('eSum', 'eSumErr', usedUp || sum > 0 ? '' : 'צריך לכתוב סכום, למשל 100');
  const kind = pickedKind(), url = kind === 'link' ? findLink($('eLink').value) : '';
  const until = kind === 'card' ? expDate($('eExp').value) : $('eDate').value;
  const badLink = fail('eLink', 'eLinkErr', kind === 'link' && !url ? 'לא מצאנו כאן קישור. צריך להדביק אותו מההודעה' : '');
  const badExp = fail('eExp', 'eExpErr', until === undefined ? 'צריך לכתוב חודש ושנה, למשל 08/27' : '');
  const bad = badShop ? 'eShop' : badSum ? 'eSum' : badLink ? 'eLink' : badExp ? 'eExp' : '';
  if (bad) return $(bad).focus();
  const data = { shop, until, kind, link: kind === 'link' ? url : c?.link || '', code: kind === 'link' ? '' : $('eCode').value.trim(), cvv: kind === 'card' ? $('eCvv').value : '' };
  const twin = twinOf(data, c?.id), more = e.submitter?.value === 'more';
  const keep = () => keepCoupon(c && cur(), data, sum, more);
  if (!twin || (c && sameKey(c) === sameKey(data))) return keep();
  ask(`${kind === 'link' ? 'הקישור' : 'המספר'} הזה כבר ברשימה: ${twin.shop}, ${left(twin) ? 'נשאר ' + inText(left(twin)) : 'קופון שנגמר'}. לשמור עוד אחד?`, 'כן, לשמור בכל זאת', keep);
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
$('del').onclick = () => ask(`למחוק את הקופון של ${cur().shop}? אי אפשר לבטל מחיקה.`, 'כן, למחוק', () => {
  const c = cur();
  if (c) { Object.assign(c, { del: true, shop: '', code: '', link: '', cvv: '', until: '', base: 0, uses: [] }); touch(c); }
  closeAll('store'); save(); toast('הקופון נמחק');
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
  const li = make('li'), h = make('h3', '', `קופון ${i + 1}`), body = make('div', 'body'), b = make('button', 'btn quiet');
  if (it.twin) h.append(make('span', 'when over', 'כבר ברשימה'));
  const field = (id, label, value, attrs) => {
    const f = make('div', 'field'), l = make('label', '', label), input = make('input'), err = make('p', 'err');
    input.id = id + i; l.htmlFor = input.id; input.value = value; err.id = input.id + 'Err'; err.setAttribute('role', 'alert');
    input.autocomplete = 'off'; input.setAttribute('aria-describedby', err.id);
    for (const k in attrs) input.setAttribute(k, attrs[k]);
    if (id === 'iSum') { const w = make('div', 'sum'); w.append(input); f.append(l, w, err); } else f.append(l, input, err);
    return f;
  };
  const facts = make('div', 'facts'), exp = whenText(it)[0];
  if (it.code) facts.append(make('span', 'num', showNum(it.code)));
  if (it.link) { const u = make('span', '', 'קישור: '); u.append(make('b', '', new URL(it.link).hostname)); facts.append(u); }
  if (it.near) facts.append(make('p', 'err', `ליד המספר היו עוד ספרות: \u2066${it.near}\u2069. כדאי להשוות להודעה`));
  const more = [it.cvv && 'CVV / קוד סודי: ' + it.cvv, exp || 'בלי תוקף'].filter(Boolean).join(' · ');
  facts.append(make('div', '', more));
  body.append(facts, field('iShop', 'שם החנות', it.shop, { maxlength: 60 }), field('iSum', 'כמה כסף יש בקופון?', it.sum ? it.sum / 100 : '', { inputmode: 'decimal' }));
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
  id: c.id, shop: c.shop, base: c.base, until: c.until || '', kind: kindOf(c), code: c.code || '', link: c.link || '', cvv: c.cvv || '', mod: c.mod, del: !!c.del,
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
function sync() {
  if (!link) return Promise.resolve();
  if (busy) { again = true; return busy; }
  const l = link;
  return busy = (async () => {
    try {
      do { again = false; await exchange(l); } while (again && link === l);
      if (link === l) $('syncState').textContent = 'מסונכרן';
    } catch {
      if (link === l) $('syncState').textContent = 'נשמר במכשיר הזה. יסתנכרן כשיהיה חיבור.';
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
  $('syncState').textContent = l ? 'מסתנכרן…' : '';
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

/* ---------- הפעלה ---------- */
// טקסט ענק בהגדרות הטלפון: מגדילים, אבל לא עד שהמסך נשבר
const root = document.documentElement;
function capText() { root.style.fontSize = ''; if (parseFloat(getComputedStyle(root).fontSize) > 25) root.style.fontSize = '25px'; }
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
$('install').hidden = !(/iPhone|iPad/.test(navigator.userAgent) && !standalone);
let worker = null, stale = false;
$('ver').textContent = 'גרסה ' + VERSION;
// גרסה חדשה הותקנה: נטענת מיד, או בחזרה הבאה לאפליקציה אם באמצע הקלדה
function refresh() { if (stale && !['editPage', 'importPage', 'partPage', 'syncPage', 'ask'].some(d => $(d).open)) location.reload(); }
document.addEventListener('visibilitychange', () => {
  listen();
  if (document.hidden) return;
  refresh(); capText(); render(); sync(); worker?.update().catch(() => {});
});
capText(); load(); render(); startSync();
addEventListener('resize', fitAll); document.fonts?.ready.then(fitAll);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => worker = r, () => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { stale = true; refresh(); } });
}
