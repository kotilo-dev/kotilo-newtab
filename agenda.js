'use strict';
/* Ajanda kartı: bugünden itibaren 7 gün. Dört kaynak:
   1. Kullanıcının eklediği etkinlikler: storage.sync → "events": [{ id, title, date: 'YYYY-MM-DD', time: 'HH:MM' | '' }].
   2. Resmî tatiller (calendar.js getHolidays; Ayarlar → Bölge'de seçilen ülke).
   3. Önümüzdeki 7 güne düşen geri sayımlar (countdown.js).
   4. İsteğe bağlı ICS takvim adresi (Google, Outlook, Apple "gizli iCal adresi"). Adres storage.local "icsUrl"de durur
      (gizli bir bağlantıdır, senkronlanmaz); o site için izin, adres kaydedilirken bir kez istenir (optional_host_permissions).
      Takvim en çok 30 dakikada bir indirilir; ayrıştırılmış hâli storage.local "icsCache"te tutulur.
   ICS desteği temel düzeydedir: tek seferlik ve tekrarlayan etkinlikler (DAILY/WEEKLY/MONTHLY/YEARLY; INTERVAL, COUNT,
   UNTIL, BYDAY, BYMONTHDAY, BYMONTH), EXDATE ve tekil değişiklikler (RECURRENCE-ID). Saat dilimi (TZID) Intl ile çevrilir;
   tanınmayan dilim adlarında (ör. Outlook'un Windows adları) saat bu cihazın saatiyle yorumlanır.
   newtab.js, manage.js, calendar.js ve countdown.js'ten sonra yüklenir. */
let events = [];
let icsUrl = '', icsCache = null, icsBusy = false;
const AG_DAYS = 7, EV_MAX = 100, ICS_TTL = 30 * 60e3;
const agDayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'short' });
const agTimeFmt = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' });
const BYDAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const pad2 = (n) => String(n).padStart(2, '0');

/* ---------- ICS ayrıştırma ---------- */
const tzFmt = {};
// Belirli bir saat dilimindeki duvar saatini gerçek ana çevirir (bir düzeltme adımı; yaz saati sınırında en çok 1 saat kayabilir).
function zonedDate(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  try {
    const f = tzFmt[tz] || (tzFmt[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    const p = Object.fromEntries(f.formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
    const asUtc = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return new Date(guess - (asUtc - guess));
  } catch { return new Date(y, mo - 1, d, h, mi, s); } // tanınmayan dilim: yerel saat
}
function icsDate(v, P = {}) {
  const m = String(v).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h === undefined || P.VALUE === 'DATE') return { day: `${y}-${mo}-${d}`, allDay: true };
  const dt = z ? new Date(Date.UTC(+y, mo - 1, +d, +h, +mi, +(s || 0)))
    : P.TZID ? zonedDate(+y, +mo, +d, +h, +mi, +(s || 0), P.TZID.replace(/^"|"$/g, ''))
    : new Date(+y, mo - 1, +d, +h, +mi, +(s || 0));
  return { day: ymd(dt), time: pad2(dt.getHours()) + ':' + pad2(dt.getMinutes()), allDay: false };
}
const unescapeIcs = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
function parseIcs(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const evs = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { ex: [] }; continue; }
    if (line === 'END:VEVENT') { if (cur && cur.start && cur.status !== 'CANCELLED') evs.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const P = Object.fromEntries(params.map((p) => { const j = p.indexOf('='); return [p.slice(0, j).toUpperCase(), p.slice(j + 1)]; }));
    const val = line.slice(i + 1);
    switch (name.toUpperCase()) {
      case 'SUMMARY': cur.title = unescapeIcs(val).slice(0, 200); break;
      case 'DTSTART': cur.start = icsDate(val, P); break;
      case 'DTEND': cur.end = icsDate(val, P); break;
      case 'RRULE': cur.rrule = Object.fromEntries(val.split(';').map((kv) => kv.split('=')).map(([k, v]) => [k.toUpperCase(), v])); break;
      case 'EXDATE': for (const v of val.split(',')) { const d = icsDate(v, P); if (d) cur.ex.push(d.day); } break;
      case 'RECURRENCE-ID': cur.recId = icsDate(val, P); break;
      case 'UID': cur.uid = val; break;
      case 'STATUS': cur.status = val.toUpperCase(); break;
    }
  }
  // Tekil değişiklikler (RECURRENCE-ID): asıl tekrarın o günü atlanır, değişmiş hâli tek etkinlik olarak kalır.
  const moved = {};
  for (const e of evs) if (e.recId && e.uid) (moved[e.uid] = moved[e.uid] || []).push(e.recId.day);
  for (const e of evs) if (e.rrule && !e.recId && moved[e.uid]) e.ex.push(...moved[e.uid]);
  return evs.map(({ uid, status, recId, ...e }) => e);
}

/* ---------- Tekrar kuralı: bir gün bu etkinliğin günü mü? ---------- */
const dayDiffs = (a, b) => Math.round((b - a) / 864e5);
function ruleHit(e, start, D) {
  const R = e.rrule, iv = Math.max(1, +R.INTERVAL || 1), diff = dayDiffs(start, D);
  const byday = R.BYDAY ? R.BYDAY.split(',').map((x) => x.match(/^([+-]?\d+)?([A-Z]{2})$/)).filter(Boolean) : null;
  const wdOk = !byday || byday.some((m) => BYDAY[m[2]] === D.getDay());
  switch (R.FREQ) {
    case 'DAILY': return diff % iv === 0 && wdOk;
    case 'WEEKLY': {
      const week = Math.floor((diff + (start.getDay() + 6) % 7) / 7); // başlangıç haftasının pazartesisinden sayılır
      const days = byday ? byday.map((m) => BYDAY[m[2]]) : [start.getDay()];
      return week % iv === 0 && days.includes(D.getDay());
    }
    case 'MONTHLY': {
      const months = (D.getFullYear() - start.getFullYear()) * 12 + D.getMonth() - start.getMonth();
      if (months % iv) return false;
      if (byday) return byday.some((m) => {
        if (BYDAY[m[2]] !== D.getDay()) return false;
        if (!m[1]) return true;
        const n = +m[1], dim = new Date(D.getFullYear(), D.getMonth() + 1, 0).getDate();
        return n > 0 ? Math.ceil(D.getDate() / 7) === n : Math.ceil((dim - D.getDate() + 1) / 7) === -n; // 2MO = ayın 2. pazartesi, -1FR = son cuma
      });
      if (R.BYMONTHDAY) return R.BYMONTHDAY.split(',').map(Number).includes(D.getDate());
      return D.getDate() === start.getDate();
    }
    case 'YEARLY': {
      if ((D.getFullYear() - start.getFullYear()) % iv) return false;
      const month = R.BYMONTH ? R.BYMONTH.split(',').map((x) => x - 1) : [start.getMonth()];
      return month.includes(D.getMonth()) && D.getDate() === start.getDate();
    }
    default: return false;
  }
}
function occursOn(e, D) {
  const start = parseYmd(e.start.day), key = ymd(D);
  if (D < start) return false;
  if (!e.rrule) {
    // Tek seferlik: birden çok günlük tüm gün etkinlikleri her gününde görünür (DTEND hariç).
    if (e.start.allDay && e.end && e.end.allDay && e.end.day > e.start.day) return key < e.end.day;
    return key === e.start.day;
  }
  if (e.ex.includes(key)) return false;
  if (e.rrule.UNTIL) { const u = icsDate(e.rrule.UNTIL); if (u && key > u.day) return false; }
  if (!ruleHit(e, start, D)) return false;
  if (e.rrule.COUNT) {
    // COUNT için başlangıçtan bu güne kadar kaç kez geçtiği sayılır (en çok 10 yıl geriye).
    let n = 0;
    const d = new Date(start);
    for (let i = 0; i < 3660 && d <= D; i++, d.setDate(d.getDate() + 1)) if (ruleHit(e, start, d)) n++;
    if (n > +e.rrule.COUNT) return false;
  }
  return true;
}

/* ---------- ICS indirme ---------- */
const icsFetchUrl = (u) => u.replace(/^webcal:/i, 'https:');
async function loadIcs(force) {
  if (!icsUrl || icsBusy) return;
  if (!force && icsCache && icsCache.url === icsUrl && Date.now() - icsCache.at < ICS_TTL) return;
  icsBusy = true;
  $('agState').textContent = t('ag.loading');
  try {
    const r = await fetch(icsFetchUrl(icsUrl), { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const text = await r.text();
    if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('not ics');
    // Yer kazanmak için yalnızca tekrarlayanlar ve yakın tarihli tek seferlikler saklanır.
    const today = ymd(new Date()), lim = ymd(new Date(Date.now() + 60 * 864e5)), past = ymd(new Date(Date.now() - 864e5 * 40));
    const evs = parseIcs(text).filter((e) => e.rrule
      ? !(e.rrule.UNTIL && (icsDate(e.rrule.UNTIL) || {}).day < today)
      : (e.end && e.end.day >= today && e.start.day <= lim) || (e.start.day >= past && e.start.day <= lim));
    icsCache = { url: icsUrl, at: Date.now(), evs };
    await store.set('icsCache', icsCache);
    $('agState').textContent = '';
  } catch (err) {
    console.warn('[new-tab] ics', err);
    $('agState').textContent = t('ag.icsFail');
  } finally { icsBusy = false; }
  renderAgenda();
}

/* ---------- Çizim ---------- */
async function renderAgenda() {
  const days = Array.from({ length: AG_DAYS }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); return d; });
  const years = [...new Set(days.map((d) => d.getFullYear()))];
  const hol = Object.assign({}, ...(await Promise.all(years.map((y) => getHolidays(y).catch(() => ({}))))));
  const groups = days.map((D, i) => {
    const key = ymd(D);
    const items = [];
    for (const e of events) if (e.date === key) items.push({ time: e.time || '', title: e.title, kind: 'own', ev: e });
    for (const name of hol[key] || []) items.push({ time: '', title: name, kind: 'hol' });
    for (const c of (typeof countdowns !== 'undefined' ? countdowns : [])) if (c.date === key) items.push({ time: '', title: c.title, kind: 'cd' });
    for (const e of (icsCache && icsCache.url === icsUrl ? icsCache.evs : [])) {
      if (occursOn(e, D)) items.push({ time: e.start.allDay ? '' : e.start.time, title: e.title || t('ag.untitled'), kind: 'ics' });
    }
    items.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    return { D, i, items };
  }).filter((g) => g.items.length);
  if (!groups.length) { $('agList').replaceChildren(el('div', { class: 'card-empty', text: t('ag.empty') })); return; }
  $('agList').replaceChildren(...groups.map(({ D, i, items }) => el('div', { class: 'ag-day' },
    el('div', { class: 'ag-date' + (i === 0 ? ' today' : ''), text: i === 0 ? t('ag.today') : i === 1 ? t('ag.tomorrow') : agDayFmt.format(D) }),
    ...items.map(agItem))));
}
const AG_ICON = { hol: '🎌', cd: '⏳', ics: '', own: '' };
function agItem(it) {
  const time = it.time ? agTimeFmt.format(new Date(2000, 0, 1, ...it.time.split(':').map(Number))) : t('ag.allDay');
  const row = el('div', { class: 'ag-item ' + it.kind },
    el('span', { class: 'ag-time', text: time }),
    el('span', { class: 'ag-title', text: (AG_ICON[it.kind] ? AG_ICON[it.kind] + ' ' : '') + it.title }));
  if (it.kind === 'own') {
    const del = el('button', { class: 'row-del', type: 'button', title: t('common.delete'), 'aria-label': t('common.delete'), text: '✕' });
    del.addEventListener('click', (e) => { e.stopPropagation(); events = events.filter((x) => x !== it.ev); saveEvents(); });
    row.append(del);
    row.tabIndex = 0;
    row.title = t('menu.edit');
    row.addEventListener('click', () => editEvent(it.ev));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') editEvent(it.ev); });
  }
  return row;
}

function saveEvents() {
  const old = ymd(new Date(Date.now() - 864e5));
  events = events.filter((e) => e.date >= old).slice(0, EV_MAX); // geçmiş etkinlikler kendiliğinden silinir
  syncStore.set('events', events);
  renderAgenda();
}
async function editEvent(e, preset) {
  const v = await openDialog({ title: e ? t('ag.editTitle') : t('ag.addTitle'), fields: [
    { key: 'title', label: t('ag.what'), value: e ? e.title : preset || '', placeholder: t('ag.whatPh'), required: true },
    { key: 'date', label: t('cd.date'), type: 'date', value: e ? e.date : ymd(new Date()), required: true },
    { key: 'time', label: t('ag.time'), type: 'time', value: e ? e.time : '' }],
    okText: e ? t('common.save') : t('common.add') });
  if (!v || !v.title || !isYmd(v.date)) return;
  const time = /^\d{2}:\d{2}$/.test(v.time) ? v.time : '';
  if (e) Object.assign(e, { title: v.title.slice(0, 120), date: v.date, time });
  else events.push({ id: Date.now(), title: v.title.slice(0, 120), date: v.date, time });
  saveEvents();
}
$('agAdd').addEventListener('click', () => editEvent(null));

/* ---------- ICS adresi formu ---------- */
$('agCfg').addEventListener('click', () => {
  const f = $('agForm');
  f.hidden = !f.hidden;
  $('agIcs').value = icsUrl;
  $('agIcsDel').hidden = !icsUrl;
  if (!f.hidden) $('agIcs').focus();
});
$('agForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const raw = $('agIcs').value.trim();
  let u;
  try { u = new URL(icsFetchUrl(raw)); } catch { u = null; }
  if (!u || u.protocol !== 'https:') { $('agState').textContent = t('ag.icsBad'); return; }
  const save = async (ok) => {
    if (!ok) { $('agState').textContent = t('ag.icsDenied'); return; }
    icsUrl = raw;
    await store.set('icsUrl', icsUrl);
    $('agForm').hidden = true;
    loadIcs(true);
  };
  // İzin isteği kullanıcı hareketinin içinde, beklemeden yapılmalı (Firefox başka türlü reddeder).
  if (isExt && ext.permissions) ext.permissions.request({ origins: [u.origin + '/*'] }).then(save, () => save(false));
  else save(true);
});
$('agIcsDel').addEventListener('click', async () => {
  icsUrl = ''; icsCache = null;
  await store.set('icsUrl', ''); await store.set('icsCache', null);
  $('agForm').hidden = true; $('agState').textContent = '';
  renderAgenda();
});

(async function initAgenda() {
  const [ev, url, cache] = await Promise.all([syncStore.get('events', []), store.get('icsUrl', ''), store.get('icsCache', null)]);
  events = Array.isArray(ev) ? ev.filter((e) => e && isYmd(e.date) && typeof e.title === 'string') : [];
  icsUrl = typeof url === 'string' ? url : '';
  icsCache = cache && Array.isArray(cache.evs) ? cache : null;
  const card = $('wAgenda');
  const refresh = () => { if (!card.hidden) { renderAgenda(); loadIcs(); } };
  card.addEventListener('cardshow', refresh);
  refresh();
  setInterval(refresh, 10 * 60e3); // gün dönümü ve takvim güncellemesi (loadIcs kendi süresine bakar)
  if (isExt) ext.storage.onChanged.addListener((ch, area) => {
    if (area === 'sync' && ch.events) { events = Array.isArray(ch.events.newValue) ? ch.events.newValue : []; renderAgenda(); }
  });
})();
