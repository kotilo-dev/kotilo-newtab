'use strict';
/* Okuma listesi kartı: "sonra oku" bağlantıları. storage.local → "reading": [{ id, url, title, added }].
   Ekleme: kartın altındaki kutu, sayfaya ya da bağlantıya sağ tık → "Okuma listesine ekle" (background.js, contextMenus)
   ve komut paleti (">oku <adres>"). Tıklamak bağlantıyı açar; ✓ okundu olarak listeden çıkarır.
   Yalnızca bu cihazda durur (senkron deposu küçük, liste uzayabilir) ve yedeğe girer.
   newtab.js ve manage.js'ten sonra yüklenir ($, el, store, favImg, hostOf, normalizeUrl). */
let reading = [];
const READ_MAX = 200;
const relFmt = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
function relTime(ts) {
  const s = (ts - Date.now()) / 1000;
  for (const [u, n] of [['year', 31536e3], ['month', 2592e3], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(s) >= n) return relFmt.format(Math.round(s / n), u);
  }
  return relFmt.format(0, 'minute');
}

async function addReading(url, title) {
  const u = normalizeUrl(String(url || '').trim());
  if (!u) return false;
  reading = (await store.get('reading', [])) || []; // başka sekme ya da sağ tık menüsü bu arada eklemiş olabilir
  if (!reading.some((r) => r.url === u)) {
    reading.unshift({ id: Date.now(), url: u, title: String(title || '').slice(0, 200), added: Date.now() });
    reading = reading.slice(0, READ_MAX);
    await store.set('reading', reading);
  }
  renderReading();
  return true;
}
async function removeReading(r) {
  reading = reading.filter((x) => x.id !== r.id);
  await store.set('reading', reading);
  renderReading();
}

function readRow(r) {
  const done = el('button', { class: 'row-del', type: 'button', title: t('read.done'), 'aria-label': t('read.done'), text: '✓' });
  done.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); removeReading(r); });
  const a = el('a', { class: 'read-row', href: r.url, title: r.url },
    favImg(r.url, 'read-fav'),
    el('span', { class: 'read-text' }, el('span', { class: 'read-title', text: r.title || hostOf(r.url) }), el('small', { class: 'muted', text: hostOf(r.url) + ' · ' + relTime(r.added) })),
    done);
  a.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openMenu(e.clientX, e.clientY, [
      { label: t('menu.openNewTab'), run: () => window.open(r.url, '_blank') },
      { label: t('read.openDone'), run: () => { window.open(r.url, '_blank'); removeReading(r); } },
      '-',
      { label: t('read.done'), run: () => removeReading(r) },
    ]);
  });
  return a;
}
function renderReading() {
  $('readList').replaceChildren(...(reading.length ? reading.map(readRow) : [el('div', { class: 'card-empty', text: t('read.empty') })]));
  $('readCount').textContent = reading.length ? String(reading.length) : '';
}
$('readForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('readInput').value.trim();
  if (!v) return;
  if (await addReading(v)) $('readInput').value = '';
  else $('readInput').classList.add('bad');
});
$('readInput').addEventListener('input', () => $('readInput').classList.remove('bad'));

(async function initReading() {
  const v = await store.get('reading', []);
  reading = Array.isArray(v) ? v : [];
  renderReading();
  if (isExt) ext.storage.onChanged.addListener((ch, area) => {
    if (area === 'local' && ch.reading) { reading = Array.isArray(ch.reading.newValue) ? ch.reading.newValue : []; renderReading(); }
  });
})();
