'use strict';
/* Alışkanlık kartı: her gün işaretlenen alışkanlıklar, seri (streak) ve son 7 gün.
   storage.sync → "habits": [{ id, name, d: [gün numarası, ...] }]. Gün numarası = yerel tarihin 1970'ten beri gün sayısı;
   tarih metni yerine sayı tutmak senkron deposunun kayıt başına 8 KB sınırında yer kazandırır. Son HAB_KEEP gün saklanır,
   bu yüzden seri en fazla HAB_KEEP gün sayılır ("100+" gösterilir).
   newtab.js, manage.js ve countdown.js'ten sonra yüklenir. */
let habits = [];
const HAB_MAX = 10, HAB_KEEP = 100;
const dayNum = (d = new Date()) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const habDayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'narrow' });
const habLongFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'short' });

function saveHabits() {
  const min = dayNum() - HAB_KEEP;
  for (const h of habits) h.d = [...new Set(h.d)].filter((n) => n > min).sort((a, b) => a - b);
  syncStore.set('habits', habits);
  renderHabits();
}
// Bugün işaretliyse bugünden, değilse dünden geriye kesintisiz gün sayısı (bugün henüz yapılmadı diye seri bozulmaz).
function streak(h) {
  const s = new Set(h.d);
  let n = dayNum();
  if (!s.has(n)) n -= 1;
  let k = 0;
  while (s.has(n - k)) k++;
  return k;
}
function toggleDay(h, n) {
  const i = h.d.indexOf(n);
  if (i >= 0) h.d.splice(i, 1); else h.d.push(n);
  saveHabits();
}

function habRow(h) {
  const today = dayNum(), s = new Set(h.d), st = streak(h);
  const days = Array.from({ length: 7 }, (_, i) => {
    const n = today - 6 + i;
    const date = new Date((n * 864e5) + new Date().getTimezoneOffset() * 6e4);
    const on = s.has(n);
    const b = el('button', { class: 'hab-day' + (on ? ' on' : '') + (n === today ? ' today' : ''), type: 'button',
      title: habLongFmt.format(date) + (on ? ' ✓' : ''), 'aria-label': h.name + ', ' + habLongFmt.format(date), 'aria-pressed': String(on), text: habDayFmt.format(date) });
    b.addEventListener('click', () => toggleDay(h, n));
    return b;
  });
  const row = el('div', { class: 'hab-row' },
    el('div', { class: 'hab-name' }, el('span', { text: h.name }), el('small', { class: 'muted', text: st ? '🔥 ' + (st >= HAB_KEEP ? HAB_KEEP + '+' : st) : '' })),
    el('div', { class: 'hab-days' }, ...days));
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openMenu(e.clientX, e.clientY, [
      { label: t('menu.rename'), run: () => editHabit(h) },
      { label: t('common.delete'), danger: true, run: () => { habits = habits.filter((x) => x !== h); saveHabits(); } },
    ]);
  });
  return row;
}
function renderHabits() {
  $('habList').replaceChildren(...(habits.length ? habits.map(habRow) : [el('div', { class: 'card-empty', text: t('hab.empty') })]));
  $('habAdd').hidden = habits.length >= HAB_MAX;
}
async function editHabit(h) {
  const v = await openDialog({ title: h ? t('menu.rename') : t('hab.addTitle'), fields: [{ key: 'name', label: t('dlg.name'), value: h ? h.name : '', placeholder: t('hab.namePh'), required: true }],
    okText: h ? t('common.save') : t('common.add') });
  if (!v || !v.name) return;
  if (h) h.name = v.name.slice(0, 40); else habits.push({ id: Date.now(), name: v.name.slice(0, 40), d: [] });
  saveHabits();
}
$('habAdd').addEventListener('click', () => editHabit(null));

(async function initHabits() {
  const v = await syncStore.get('habits', []);
  habits = Array.isArray(v) ? v.filter((h) => h && typeof h.name === 'string' && Array.isArray(h.d)) : [];
  renderHabits();
  let day = dayNum();
  setInterval(() => { if (dayNum() !== day) { day = dayNum(); renderHabits(); } }, 60e3);
  if (isExt) ext.storage.onChanged.addListener((ch, area) => {
    if (area === 'sync' && ch.habits) { habits = Array.isArray(ch.habits.newValue) ? ch.habits.newValue : []; renderHabits(); }
  });
})();
