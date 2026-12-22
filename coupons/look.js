'use strict';
// העיצוב והגופן נבחרים בהגדרות ונשמרים בטלפון הזה. רץ לפני הציור הראשון, כדי שהמסך לא יחליף צבע בפתיחה.
const LOOKS = { classic: ['#f2f2f7', '#000000'], ticket: ['#dfe5f3', '#161c2b'], wallet: ['#f7f7fa', '#101218'] };
function setLook(name) {
  const look = Object.hasOwn(LOOKS, name) ? name : 'classic';
  document.documentElement.dataset.look = look;
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => { m.content = LOOKS[look][i]; });
  return look;
}
// גופן: ריק = הגופן המקורי של העיצוב
const FONTS = { heebo: 'Heebo', rubik: 'Rubik', assistant: 'Assistant', varela: 'Varela Round', alef: 'Alef', noto: 'Noto Sans Hebrew' };
function setFont(name) {
  const font = Object.hasOwn(FONTS, name) ? name : '';
  if (font) document.documentElement.dataset.font = font; else delete document.documentElement.dataset.font;
  return font;
}
let saved = {};
try { saved = JSON.parse(localStorage.getItem('coupons.prefs') || '{}') || {}; } catch {}
setLook(saved.look); setFont(saved.font);
