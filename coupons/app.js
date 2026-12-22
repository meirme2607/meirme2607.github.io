'use strict';
// כתובת מסד הנתונים של Firebase. כל עוד היא ריקה, הסנכרון מוסתר והכול נשמר רק במכשיר.
const DB = '';

const $ = id => document.getElementById(id);
const KEY = 'coupons.v2', OLD_KEY = 'coupons.v1', SYNC_KEY = 'coupons.sync';
// כל הסכומים נשמרים באגורות שלמות.
// קופון: {id, shop, base, until:'YYYY-MM-DD'|'', code, mod, del, uses:[{id, at, sum, off}]}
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

function card(title, count, first, sum, onclick) {
  const li = make('li'), b = make('button', 'coupon'), who = make('span', 'who'), stub = make('span', 'left');
  who.append(make('span', 'shop', title));
  if (count > 1) who.append(make('span', 'when', `${count} קופונים`));
  if (sum) {
    const [t, k] = whenText(first);
    if (t) who.append(make('span', 'when ' + k, count > 1 && k === 'soon' ? 'הקרוב: ' + t : t));
    if (k === 'over') b.classList.add('expired');
    stub.append(make('small', '', count > 1 ? 'נשאר ביחד' : 'נשאר'));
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
  $('sList').replaceChildren(...list.map(c => card(c.code ? `קוד \u2066…${c.code.slice(-4)}\u2069` : 'קופון', 1, c, left(c), () => openView(c.id))));
}
function openStore(key) { storeKey = key; fillStore(); $('store').showModal(); $('store').scrollTop = 0; }

function fillView() {
  const c = cur(), n = left(c), uses = liveUses(c);
  $('vShop').textContent = c.shop;
  $('vLabel').textContent = n ? 'נשאר בקופון' : 'הקופון נגמר';
  $('vLeft').textContent = money(n);
  const [t, k] = n ? whenText(c) : ['', ''];
  $('vWhen').textContent = t; $('vWhen').className = 'when ' + k; $('vWhen').hidden = !t;
  $('vCodeBox').hidden = !c.code;
  $('vCode').textContent = /^\d{7,}$/.test(c.code) ? c.code.replace(/(\d{4})(?=\d)/g, '$1 ') : c.code;
  $('vActions').hidden = !n;
  $('vUses').hidden = !uses.length;
  $('vUses').querySelector('ul').replaceChildren(...uses.slice().reverse().map(u => {
    const li = make('li'); li.append(make('span', '', showDate(new Date(u.at))), make('b', 'money', money(u.sum))); return li;
  }));
  if (uses.length) $('undo').textContent = `טעות? החזרת ${inText(uses.at(-1).sum)} לקופון`;
}
function openView(id) { currentId = id; fillView(); $('view').showModal(); $('view').scrollTop = 0; }

function closeAll(except) { document.querySelectorAll('dialog[open]').forEach(d => d.id !== except && d.close()); }
function toast(t) {
  // דיאלוג פתוח מסתיר את מה שמתחתיו, ולכן ההודעה נכנסת לתוכו
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append($('toast'));
  $('toast').textContent = t; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 5000);
}
function ask(q, yes, fn) { $('askQ').textContent = q; $('askYes').textContent = yes; onYes = fn; $('ask').showModal(); }
function fail(input, err, text) {
  $(err).textContent = text;
  $(input).setAttribute('aria-invalid', !!text);
  return !!text;
}
async function copy(button, text) {
  const was = button.dataset.label ||= button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'הועתק'; }
  catch { button.textContent = 'לא הצלחנו להעתיק'; }
  setTimeout(() => button.textContent = was, 2500);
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
$('copy').onclick = () => copy($('copy'), cur().code);

function fillPart() {
  $('pTitle').replaceChildren(cur().shop + ': נשארו ', make('span', 'money', money(left(cur()))));
  $('pSum').oninput();
}
$('usePart').onclick = () => {
  $('pSum').value = ''; fillPart();
  $('partPage').showModal(); $('pSum').focus();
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

function openEdit(c, shop = '') {
  currentId = c ? c.id : null;
  $('eTitle').textContent = c ? 'עריכת הקופון' : 'קופון חדש';
  $('eShop').value = c?.shop || shop;
  $('eSum').value = c ? left(c) / 100 : '';
  $('eDate').value = c?.until || '';
  $('eCode').value = c?.code || '';
  $('del').hidden = !c; $('more').hidden = !!c;
  $('eSum').closest('.field').hidden = !!c && !left(c);
  const shops = c || shop ? [] : [...new Map(live().reverse().map(x => [keyOf(x.shop), x.shop])).values()].reverse().slice(0, 6);
  $('eShops').hidden = !shops.length;
  $('eShops').replaceChildren(...shops.map(name => {
    const b = make('button', '', name); b.type = 'button';
    b.onclick = () => { $('eShop').value = name; fail('eShop', 'eShopErr', ''); $('eSum').focus(); };
    return b;
  }));
  dateLook(); fail('eShop', 'eShopErr', ''); fail('eSum', 'eSumErr', '');
  if (!$('editPage').open) $('editPage').showModal();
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
  const c = cur(), shop = $('eShop').value.trim(), usedUp = c && !left(c);
  const sum = usedUp ? 0 : parseMoney($('eSum').value);
  const badShop = fail('eShop', 'eShopErr', shop ? '' : 'צריך לכתוב את שם החנות');
  const badSum = fail('eSum', 'eSumErr', usedUp || sum > 0 ? '' : 'צריך לכתוב סכום, למשל 100');
  if (badShop || badSum) return $(badShop ? 'eShop' : 'eSum').focus();
  const data = { shop, until: $('eDate').value, code: $('eCode').value.trim() };
  if (c) { Object.assign(c, data); if (!usedUp) c.base = sum + used(c); touch(c); }
  else { const n = { id: newId(), base: sum, uses: [], ...data }; touch(n); coupons.push(n); }
  navigator.storage?.persist?.().catch(() => {});
  if (e.submitter?.value === 'more') {
    save(); openEdit(null, shop); $('eDate').value = data.until; dateLook();
    return toast(`נשמר. עכשיו הקופון הבא של ${shop}`);
  }
  closeAll('store'); save(); toast('הקופון נשמר');
};
$('del').onclick = () => ask(`למחוק את הקופון של ${cur().shop}? אי אפשר לבטל מחיקה.`, 'כן, למחוק', () => {
  const c = cur();
  if (c) { Object.assign(c, { del: true, shop: '', code: '', until: '', base: 0, uses: [] }); touch(c); }
  closeAll('store'); save(); toast('הקופון נמחק');
});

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
  id: c.id, shop: c.shop, base: c.base, until: c.until || '', code: c.code || '', mod: c.mod, del: !!c.del,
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
  const res = await fetch(l.url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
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
    const res = await fetch(l.url, { method: 'PUT', body: JSON.stringify({ v: (remote?.v || 0) + 1, d: await seal(l, text) }), signal: AbortSignal.timeout(15000) });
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
  $('yShow').textContent = l ? showCode(l.code) : '';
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
$('openSync').onclick = () => { fail('yCode', 'yErr', ''); $('yCode').value = ''; $('syncPage').showModal(); };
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
let worker = null;
document.addEventListener('visibilitychange', () => {
  listen();
  if (document.hidden) return;
  capText(); render(); sync(); worker?.update().catch(() => {});
});
capText(); load(); render(); startSync();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => worker = r, () => {});
  // גרסה חדשה הותקנה: נטענת מיד, אם לא באמצע משהו
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !document.querySelector('dialog[open]')) location.reload(); });
}
