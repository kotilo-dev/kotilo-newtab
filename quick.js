/* =========================================================
   Hızlı erişim kartı: kullanıcının eklediği siteler, simgeli kare düğmeler (tile) olarak.
   Liste storage.sync'te "quick" anahtarında tutulur ([{id, title, url}]); cihazlar arasında eşitlenir, yedeğe girer.
   Ekle: "+" düğmesi. Düzenle / yeni sekmede aç / kaldır: sağ tık menüsü (manage.js openMenu).
   Sıra: sürükle-bırak.
   ========================================================= */
let quick = [];
const QUICK_MAX = 48; // storage.sync tek anahtar sınırı (8 KB) aşılmasın

// Siteler açık düzenin bir parçasıdır: değişiklik önce taslağa yazılır, Kaydet ile düzene (Varsayılan için senkrona) gider (layouts.js).
function saveQuick() {
  noteLayoutDraft('quick');
  renderQuick();
}

function quickTile(q) {
  const a = el('a', { class: 'qtile', href: q.url, title: (q.title ? q.title + '\n' : '') + q.url, draggable: 'true', 'data-id': String(q.id) },
    el('span', { class: 'qtile-ic' }, favImg(q.url, 'qtile-fav')),
    el('span', { class: 'qtile-name', text: q.title || hostOf(q.url) }));
  a.addEventListener('click', () => trackClick(q.url));
  a.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openMenu(e.clientX, e.clientY, [
      { label: t('menu.openNewTab'), run: () => { trackClick(q.url); window.open(q.url, '_blank'); } },
      '-',
      { label: t('menu.edit'), run: () => editQuick(q) },
      { label: t('quick.remove'), danger: true, run: () => { quick = quick.filter((x) => x !== q); saveQuick(); } },
    ]);
  });
  return a;
}

function renderQuick() {
  const add = el('button', { class: 'qtile qtile-add', type: 'button', title: t('quick.addTitle'), 'aria-label': t('quick.addTitle') },
    el('span', { class: 'qtile-ic', text: '+' }), el('span', { class: 'qtile-name', text: t('quick.add') }));
  add.addEventListener('click', () => editQuick(null));
  add.hidden = quick.length >= QUICK_MAX;
  $('quickGrid').replaceChildren(...quick.map(quickTile), add);
  $('quickHint').hidden = quick.length > 0;
}

// q null ise yeni site; değilse düzenleme. Ad boşsa alan adı gösterilir.
async function editQuick(q) {
  const v = await openDialog({ title: q ? t('quick.editTitle') : t('quick.addTitle'), fields: [
    { key: 'url', label: t('dlg.url'), value: q ? q.url : '', placeholder: 'https://…' },
    { key: 'title', label: t('dlg.name'), value: q ? q.title : '', placeholder: t('quick.namePh') }],
    okText: q ? t('common.save') : t('common.add') });
  if (!v) return;
  const url = normalizeUrl(v.url);
  if (!url) return openDialog({ title: t('dlg.invalidUrl'), message: t('dlg.invalidUrlMsg'), okText: t('common.ok') });
  if (q) { q.url = url; q.title = v.title; } else quick.push({ id: Date.now(), title: v.title, url });
  saveQuick();
}

/* ---- Sürükle-bırak ile sıralama: bir kutunun soluna/sağına bırakmak önüne/arkasına koyar ---- */
const QDND = 'application/x-kotilo-quick';
let qDrag = null;
const qGrid = $('quickGrid');
const qClear = () => qGrid.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
qGrid.addEventListener('dragstart', (e) => {
  const tile = e.target.closest('.qtile[data-id]');
  if (!tile) return;
  qDrag = tile.dataset.id;
  e.dataTransfer.setData(QDND, qDrag);
  e.dataTransfer.effectAllowed = 'move';
  tile.classList.add('dragging');
});
qGrid.addEventListener('dragend', () => { qDrag = null; qClear(); qGrid.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging')); });
qGrid.addEventListener('dragover', (e) => {
  if (!qDrag) return;
  const tile = e.target.closest('.qtile[data-id]');
  e.preventDefault();
  e.stopPropagation(); // sayfanın duvar kâğıdı bırakma ipucu açılmasın
  qClear();
  if (!tile || tile.dataset.id === qDrag) return;
  const r = tile.getBoundingClientRect();
  tile.classList.add(e.clientX < r.left + r.width / 2 ? 'drop-before' : 'drop-after');
});
qGrid.addEventListener('drop', (e) => {
  if (!qDrag) return;
  e.preventDefault();
  e.stopPropagation();
  const tile = e.target.closest('.qtile[data-id]');
  const before = tile && tile.classList.contains('drop-before');
  qClear();
  if (!tile || tile.dataset.id === qDrag) return;
  const from = quick.findIndex((x) => String(x.id) === qDrag);
  const [item] = quick.splice(from, 1);
  let to = quick.findIndex((x) => String(x.id) === tile.dataset.id);
  if (!before) to += 1;
  quick.splice(to, 0, item);
  saveQuick();
});

(async function initQuick() {
  const [saved] = await Promise.all([syncStore.get('quick', []), layoutsReady]);
  baseQuick = Array.isArray(saved) ? saved : [];
  quick = structuredClone(layouts.draft?.quick || savedView().quick || []);
  renderQuick();
  if (isExt) ext.storage.onChanged.addListener((ch, area) => {
    // Başka cihazdan Varsayılan'ın siteleri değişti: yalnızca Varsayılan açık ve taslak yokken ekrana gelir.
    if (area === 'sync' && ch.quick) {
      baseQuick = Array.isArray(ch.quick.newValue) ? ch.quick.newValue : [];
      if (!activeLayout() && !layouts.draft?.quick) { quick = structuredClone(baseQuick); renderQuick(); }
    }
  });
})();
