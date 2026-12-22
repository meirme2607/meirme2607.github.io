'use strict';
// העיצוב נבחר בהגדרות ונשמר בטלפון הזה. רץ לפני הציור הראשון, כדי שהמסך לא יחליף צבע בפתיחה.
const LOOKS = { classic: ['#f2f2f7', '#000000'], ticket: ['#dfe5f3', '#161c2b'], wallet: ['#f7f7fa', '#101218'] };
function setLook(name) {
  const look = Object.hasOwn(LOOKS, name) ? name : 'classic';
  document.documentElement.dataset.look = look;
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => { m.content = LOOKS[look][i]; });
  return look;
}
try { setLook(JSON.parse(localStorage.getItem('coupons.prefs') || '{}').look); } catch { setLook(); }
