'use strict';
/* Geri sayım kartı: "Tatile 12 gün" gibi. storage.sync → "countdowns": [{ id, title, date: 'YYYY-MM-DD' }].
   Yakın tarih üstte; geçmiş tarihler "x gün önce" olarak altta kalır (kullanıcı silene kadar).
   Ajanda kartı (agenda.js) önümüzdeki 7 güne düşen geri sayımları da gösterir.
   newtab.js, manage.js ve calendar.js'ten sonra yüklenir ($, el, syncStore, openDialog, openMenu, ymd). */
let countdowns = [];
const CD_MAX = 30;
const cdDateFmt = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' });
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(parseYmd(s));
// Bugünden kaç gün sonra (geçmişse eksi). Yaz saati geçişlerinde 23/25 saatlik günler yuvarlanır.
function daysUntil(s) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((parseYmd(s) - today) / 864e5);
}

function saveCountdowns() {
  syncStore.set('countdowns', countdowns);
  renderCountdowns();
  if (typeof renderAgenda === 'function') renderAgenda();
}

function cdRow(c) {
  const n = daysUntil(c.date);
  const when = n === 0 ? t('cd.today') : n > 0 ? tn('cd.left', n) : tn('cd.ago', -n);
  const del = el('button', { class: 'row-del', type: 'button', title: t('common.delete'), 'aria-label': t('common.delete'), text: '✕' });
  del.addEventListener('click', (e) => { e.stopPropagation(); countdowns = countdowns.filter((x) => x !== c); saveCountdowns(); });
  const row = el('div', { class: 'cd-row' + (n < 0 ? ' past' : n === 0 ? ' today' : ''), role: 'button', tabindex: '0', title: t('menu.edit') },
    el('div', { class: 'cd-num' }, el('b', { text: n === 0 ? '🎉' : String(Math.abs(n)) }), n === 0 ? null : el('small', { text: tn('cd.days', Math.abs(n)) })),
    el('div', { class: 'cd-text' }, el('div', { class: 'cd-title', text: c.title }), el('small', { class: 'muted', text: when + ' · ' + cdDateFmt.format(parseYmd(c.date)) })),
    del);
  row.addEventListener('click', () => editCountdown(c));
  row.addEventListener('keydown', (e) => { if (e.key === 'Enter') editCountdown(c); });
  return row;
}
function renderCountdowns() {
  // Gelecek (yakın olan önce), sonra geçmiş (yeni geçen önce).
  const list = [...countdowns].sort((a, b) => {
    const na = daysUntil(a.date), nb = daysUntil(b.date);
    if ((na < 0) !== (nb < 0)) return na < 0 ? 1 : -1;
    return na < 0 ? nb - na : na - nb;
  });
  $('cdList').replaceChildren(...(list.length ? list.map(cdRow) : [el('div', { class: 'card-empty', text: t('cd.empty') })]));
  $('cdAdd').hidden = countdowns.length >= CD_MAX;
}

async function editCountdown(c, preset) {
  const v = await openDialog({ title: c ? t('cd.editTitle') : t('cd.addTitle'), fields: [
    { key: 'title', label: t('cd.what'), value: c ? c.title : preset || '', placeholder: t('cd.whatPh'), required: true },
    { key: 'date', label: t('cd.date'), type: 'date', value: c ? c.date : '', required: true }],
    okText: c ? t('common.save') : t('common.add') });
  if (!v || !v.title || !isYmd(v.date)) return;
  if (c) Object.assign(c, { title: v.title.slice(0, 80), date: v.date });
  else countdowns.push({ id: Date.now(), title: v.title.slice(0, 80), date: v.date });
  saveCountdowns();
}
$('cdAdd').addEventListener('click', () => editCountdown(null));

(async function initCountdowns() {
  const v = await syncStore.get('countdowns', []);
  countdowns = Array.isArray(v) ? v.filter((c) => c && isYmd(c.date) && typeof c.title === 'string') : [];
  renderCountdowns();
  // Gece yarısı geçince gün sayıları değişsin (sekme açık kalırsa).
  let day = ymd(new Date());
  setInterval(() => { const d = ymd(new Date()); if (d !== day) { day = d; renderCountdowns(); } }, 60e3);
  if (isExt) ext.storage.onChanged.addListener((ch, area) => {
    if (area === 'sync' && ch.countdowns) { countdowns = Array.isArray(ch.countdowns.newValue) ? ch.countdowns.newValue : []; renderCountdowns(); if (typeof renderAgenda === 'function') renderAgenda(); }
  });
})();
