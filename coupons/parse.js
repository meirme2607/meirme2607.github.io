'use strict';
// זיהוי קופונים מתוך טקסט של הודעה. רץ במכשיר בלבד.
// parseMessage(text, myShops) -> { items: [{shop, sum, kind, code, link, cvv, until}], said }
// sum באגורות, או 0 אם לא נמצא. said = מספר הקופונים שההודעה מזכירה, אם יש.
const SHOPS = ['סופר-פארם', 'פוקס הום', 'פוקס', 'שופרסל', 'רמי לוי', 'יוחננוף', 'ויקטורי', 'טיב טעם', 'אושר עד', 'קרפור', 'יינות ביתן',
  'קסטרו', 'רנואר', 'גולף', 'תמנון', 'שילב', 'דלתא', 'זארה', 'H&M', 'אמריקן איגל', 'טרמינל X', 'terminal x', 'ZARA', 'נעמן', 'ורדינון', 'איקאה', 'IKEA',
  'הום סנטר', 'ACE', 'מחסני חשמל', 'KSP', 'סטימצקי', 'צומת ספרים', 'BUYME', 'BUY ME', 'ביימי', 'דרים קארד', 'dream card', 'תו הזהב', 'תו פלוס', 'גוד פארם',
  'ארומה', 'קפה קפה', 'קפה גרג', 'קפה ג׳ו', 'לנדוור', 'רולדין', 'מקדונלדס', 'דומינוס', 'פיצה האט', 'וולט', 'Wolt', 'תן ביס', 'סיבוס', 'יס פלאנט', 'סינמה סיטי', 'רב חן',
  'מאסטרפיס', 'אדידס', 'נייקי', 'מגה ספורט', 'פוט לוקר', 'סקצ׳רס', 'ללין', 'סבון של פעם', 'המשביר לצרכן', 'המשביר', 'טויס אר אס', 'כפר השעשועים', 'עידן 2000', 'מקס סטוק', 'SHEIN', 'AMAZON', 'אמזון', 'Apple', 'Google Play', 'נטפליקס'];
const HEB_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

function parseMessage(raw, myShops = []) {
  let text = raw.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ').replace(/[״“”]|''/g, '"').replace(/[־–—]/g, '-').replace(/\r\n?/g, '\n');
  const whole = text;
  // מה שזוהה מוחלף בתו ריק, כדי שלא ייספר פעמיים
  const hide = (at, len) => { text = text.slice(0, at) + '\u0001'.repeat(len) + text.slice(at + len); };
  const before = (at, n) => whole.slice(Math.max(0, at - n), at).split('\n').pop();
  const scan = (re, fn) => { for (const m of [...text.matchAll(re)]) if (fn(m) !== false) hide(m.index, m[0].length); };
  const links = [], dates = [], sums = [], codes = [], cvvs = [];

  scan(/[\w.+-]+@[\w-]+\.[\w.]+/g, () => {});
  scan(/(?:https?:\/\/|www\.)[^\s<>"\u0001]+|(?:[a-z0-9-]+\.)+(?:co\.il|org\.il|com|net|io|me|ly|gl|app|link|page|il)\/[^\s<>"\u0001]+/gi, m => {
    if (/תקנון|תנאי|הסר|unsubscribe|terms|מדיניות/i.test(before(m.index, 30)) || /unsub|terms|takanon/i.test(m[0])) return;
    let v = m[0].replace(/[.,;:!?)\]]+$/, '');
    if (!/^https?:/i.test(v)) v = 'https://' + v;
    try { links.push({ at: m.index, v: new URL(v).href }); } catch {}
  });

  // תאריכים
  const pad = n => String(n).padStart(2, '0');
  const addDate = (m, y, mo, d, card) => {
    y = +y; mo = +mo; if (y < 100) y += 2000;
    const last = new Date(y, mo, 0).getDate();
    if (y < 2015 || y > 2070 || mo < 1 || mo > 12 || (d && (+d < 1 || +d > last))) return false;
    if (/רכיש|נרכש|הונפק|נשלח|הזמנה|הופק/.test(before(m.index, 25))) return;
    dates.push({ at: m.index, v: `${y}-${pad(mo)}-${pad(d || last)}`, card });
  };
  scan(/\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/g, m => addDate(m, m[1], m[2], m[3]));
  scan(/\b(\d{1,2})([./-])(\d{1,2})\2(20\d\d|\d\d)\b(?![-./]\d)/g, m => /[\d][-./]$/.test(text.slice(0, m.index)) ? false : addDate(m, m[4], m[3], m[1]));
  scan(new RegExp(`(?:\\b(\\d{1,2})\\s+)?[בל]?-?(${HEB_MONTHS.join('|')}),?\\s+(20\\d\\d)\\b`, 'g'), m => addDate(m, m[3], HEB_MONTHS.indexOf(m[2]) + 1, m[1]));
  const expWord = text.search(/תוקף|בתוקף|עד|exp|valid/i);
  scan(/\b(0?[1-9]|1[0-2])\s?\/\s?(20\d\d|\d\d)\b(?!\/)(?:[ ,|]+(\d{3})\b(?![\d-]))?/g, m => {
    if (/\/$/.test(text.slice(0, m.index)) || !(m[3] || (expWord >= 0 && expWord < m.index))) return false;
    if (addDate(m, m[2], m[1], 0, true) === false) return false;
    if (m[3]) cvvs.push({ at: m.index, v: m[3] });
  });

  // CVV או קוד סודי
  scan(/(?:cvv2?|cvc|pin|קוד\s+(?:אבטחה|סודי|אישי)|סיסמ[הא]|(?:3|שלוש)\s+ספרות(?:\s+בגב(?:\s+הכרטיס)?)?)[^\d\n\u0001]{0,12}(\d{3,8})\b/gi, m => { cvvs.push({ at: m.index, v: m[1] }); });

  // סכומים
  const NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,6}(?:\\.\\d{1,2})?)', CUR = '(?:₪|ש"ח|ש\'ח|שח(?![א-ת])|שקל(?:ים)?(?:\\s+חדשים)?|NIS\\b|ILS\\b)';
  const addSum = (m, v) => {
    if (/מינימום|מעל|בקני|בקנו|משלוח|הנח|במקום|עלות|שילמ/.test(before(m.index, 22))) return;
    const sum = Math.round(parseFloat(v.replace(/,/g, '')) * 100);
    if (sum > 0) sums.push({ at: m.index, v: sum, rest: /יתר|נותר|נשאר/.test(before(m.index, 25) + m[0]), all: /סה"?כ|כולל|ביחד/.test(before(m.index, 18)) });
  };
  scan(new RegExp(`${CUR}\\s?${NUM}(?![\\d,]*\\d)|\\b${NUM}\\s?-?${CUR}`, 'gi'), m => addSum(m, m[1] || m[2]));
  if (!sums.length) scan(new RegExp(`(?:סכום|יתרה|שווי|בסך|על\\s+סך|ע"ס|ערך)[^\\d\\n\\u0001]{0,12}${NUM}\\b(?![\\d-])`, 'g'), m => addSum(m, m[1]));

  // קודים ומספרי כרטיס
  const known = [...new Set([...myShops, ...SHOPS])].filter(s => s.trim().length > 1);
  const plain = s => s.toLowerCase().replace(/[\s\-'׳"&]/g, '');
  const names = new Set(known.map(plain));
  const LABEL = /קוד|שובר|ברקוד|קופון|כרטיס|תו |code|voucher|coupon|card/i;
  const NOTCODE = /הזמנה|טלפון|נייד|טל['.:]|ח\.?פ|עוסק|ת\.?ז|לקוח|עסקה|קבלה|וואטסאפ|whatsapp|שירות/i;
  const addCode = (m, v, at = m.index, near = '') => {
    const label = before(at, 22), d = v.replace(/[\s-]/g, '');
    if (NOTCODE.test(label)) return;
    if (!LABEL.test(label) && /^(0[57]\d{8}|0[23489]\d{7}|972\d{8,9}|1[78]00\d{6})$/.test(d)) return;
    codes.push({ at, near, v: /^\d+$/.test(d) ? d : v });
  };
  // רצף ספרות שלם, גם בקבוצות לא שוות ובכמה רווחים. אף פעם לא לוקחים רק חלק ממנו בלי לומר
  scan(/\d+(?:(?: {1,3}| ?- ?)\d+)*/g, m => {
    if (/[A-Za-z]-?$/.test(text.slice(0, m.index)) || /^-?[A-Za-z]/.test(text.slice(m.index + m[0].length))) return false;
    const g = [...m[0].matchAll(/\d+/g)].map(x => ({ d: x[0], at: m.index + x.index }));
    const long = g.filter(x => x.d.length >= 8), all = g.map(x => x.d).join('');
    if (all.length < 8) return false;
    if (g.length === 1 || (/-/.test(m[0]) && long.length < 2)) return addCode(m, all);
    if (long.length) {
      const near = g.filter(x => x.d.length >= 3 && x.d.length < 8).map(x => x.d).join(' ');
      long.forEach((x, i) => addCode(m, x.d, x.at, i === long.length - 1 ? near : ''));
    } else if (g.length >= 8 && g.length % 4 === 0 && g.every(x => x.d.length === 4)) {
      for (let i = 0; i < g.length; i += 4) addCode(m, g.slice(i, i + 4).map(x => x.d).join(''), g[i].at);
    } else addCode(m, all);
  });
  scan(/(?:קוד|שובר|ברקוד|קופון|כרטיס|code|voucher|coupon)[^\n\dA-Za-z\u0001]{0,22}?[\s:#-]\s*([A-Za-z0-9][A-Za-z0-9-]{3,29})(?![A-Za-z0-9-])/gi, m => {
    const v = m[1];
    if (names.has(plain(v)) || !(/\d/.test(v) || /^[A-Z-]{4,}$/.test(v))) return false;
    addCode(m, v, m.index + m[0].length - v.length);
  });
  scan(/\b[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g, m => {
    const v = m[0];
    if (v.replace(/-/g, '').length < 6 || !/\d/.test(v) || !/[A-Za-z]/.test(v) || names.has(plain(v))) return false;
    addCode(m, v);
  });

  // חנויות: קודם מה שכבר ברשימה, אחר כך שמות מוכרים. אותיות שימוש (ב, ל, מ, ש, ה) מותרות לפני השם
  const shops = []; let free = whole;
  for (const name of known.sort((a, b) => b.length - a.length)) {
    const body = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]?').replace(/['׳]/g, "['׳]?");
    const re = new RegExp(`(^|[^א-תA-Za-z0-9./@])((?:ו?[בלמשה]{0,2}-?))(${body})(?![א-תA-Za-z0-9]|\\.[a-z])`, 'gi');
    for (const m of [...free.matchAll(re)]) {
      const at = m.index + m[1].length + m[2].length;
      shops.push({ at, v: name === 'BUY ME' ? 'BUYME' : name });
      free = free.slice(0, at) + '\u0001'.repeat(m[3].length) + free.slice(at + m[3].length);
    }
  }
  if (!shops.length) for (const m of whole.matchAll(/(?:חנות|רשת|חנויות|למימוש ב-?|קופון ל|שובר ל|קופון של|שובר של|גיפט קארד של)[ :-]*([א-תA-Za-z][א-תA-Za-z'&]*(?: [א-תA-Za-z][א-תA-Za-z'&]*)?)(?=[ ]*(?:[,.:;!\n\d₪(-]|$|בסך|בשווי|על סך|ע"ס))/g)) shops.push({ at: m.index, v: m[1].trim() });

  const byPlace = (a, b) => a.at - b.at;
  const uniq = list => list.sort(byPlace).filter((x, i) => list.findIndex(y => y.v === x.v) === i);
  const C = uniq(codes), L = uniq(links);
  for (const l of [dates, sums, cvvs, shops]) l.sort(byPlace);

  // כל קוד או קישור הוא קופון. קוד וקישור לכל קופון מתחברים; קישור כללי אחד לכמה קודים נזרק
  let items;
  if (C.length && C.length === L.length) items = C.map((c, i) => ({ at: Math.min(c.at, L[i].at), code: c.v, near: c.near, link: L[i].v }));
  else if (C.length > 1 && L.length === 1) items = C.map(c => ({ at: c.at, code: c.v, near: c.near }));
  else items = [...C.map(c => ({ at: c.at, code: c.v, near: c.near })), ...L.map(l => ({ at: l.at, link: l.v }))].sort(byPlace);
  if (!items.length) items = sums.filter(s => !s.all).map(s => ({ at: s.at }));
  const n = items.length;

  // שיוך סכום, תאריך וכו׳: אחד לכולם, אחד לכל אחד לפי הסדר, או לפי הקרבה
  const assign = (list, set) => {
    if (!list.length) return;
    const same = list.every(x => x.v === list[0].v);
    items.forEach((it, i) => {
      let x;
      if (same) x = list[0];
      else if (list.length === n) x = list[i];
      else if (list[0].at < items[0].at) x = list.filter(y => y.at < it.at).at(-1);
      else x = list.find(y => y.at > it.at && (i === n - 1 || y.at < items[i + 1].at));
      if (x) set(it, x);
    });
  };
  const rest = sums.filter(s => s.rest), each = sums.filter(s => !s.all);
  assign(rest.length === n ? rest : n > 1 ? each : each.length ? each : sums, (it, x) => { it.sum = x.v; });
  assign(dates, (it, x) => { it.until = x.v; it.card = x.card; });
  // CVV שייך רק לקופון אחד, אף פעם לא לכולם
  if (cvvs.length === n) items.forEach((it, i) => { it.cvv = cvvs[i].v; });
  else items.forEach((it, i) => { it.cvv = cvvs.find(y => y.at > it.at && (i === n - 1 || y.at < items[i + 1].at))?.v; });
  assign(shops, (it, x) => { it.shop = x.v; });

  const said = +(whole.match(/\b(\d{1,2})\s+(?:קופונים|שוברים|תווים|תווי|שוברי|גיפט|כרטיסי)/)?.[1] || 0);
  return {
    said,
    items: items.map(i => ({
      shop: i.shop || '', sum: i.sum || 0, until: i.until || '', code: i.code || '', link: i.link || '', cvv: i.code && i.cvv || '', near: i.near || '',
      kind: i.code ? (i.cvv || (i.card && /^\d{14,19}$/.test(i.code)) ? 'card' : 'code') : i.link ? 'link' : 'code',
    })),
  };
}
if (typeof module !== 'undefined') module.exports = { parseMessage };
