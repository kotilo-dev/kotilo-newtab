/* =========================================================
   Düzenler (layouts): kayıtlı görünümler, ör. "Anime", "Odak". Ayarlar → Görünüm sekmesinin üstünde seçilir.
   Bir düzen şunları hatırlar: kartların açık/kapalı durumu ve sırası, Göster bölümündeki seçenekler, vurgu rengi,
   arka plan seçimi (bgMode, bgPick) ve kendi hızlı erişim siteleri.

   Kayıt modeli (3.3): ekrandaki değişiklik hemen görünür ama bir TASLAKTIR. Kaydet taslağı açık düzene yazar,
   Farklı kaydet taslaktan yeni bir düzen oluşturur (açık düzen değişmez), Geri al kayıtlı hâle döner.
   Taslak bu cihazda saklanır (layouts.draft); yeni sekme açınca kaybolmaz.
   - "Varsayılan" düzenin kayıtlı hâli senkrondaki değerlerdir (storage.sync "settings" görünüm alanları ve "quick").
   - Diğer düzenler yalnızca bu cihazda durur (storage.local "layouts"): arka plan fotoğrafları senkronlanamıyor
     (sync deposu kayıt başına 8 KB) ve özel bir düzen (ör. nsfw) başka cihazlara gitmemeli.
   - Arka planın canlı değeri her zaman storage.local bgMode/bgPick'tir; düzende kayıtlı olanla karşılaştırılır.
   Bu dosya settings.js ve quick.js'ten ÖNCE yüklenir: ikisi de açılışta layoutsReady'yi bekler.
   ========================================================= */
const LAYOUT_KEYS = ['cards', 'order', 'seconds', 'quote', 'focus', 'sidebar', 'weather', 'search', 'worldClocks', 'accent', 'wide', 'bgBlur', 'bgDim'];
// active: açık düzenin id'si (null = Varsayılan). baseBg: Varsayılan'ın kayıtlı arka planı.
// draft: açık düzenin kaydedilmemiş görünüm alanları ve siteleri ({layout, quick}, ikisi de null olabilir).
let layouts = { active: null, list: [], baseBg: null, draft: null };
let baseQuick = []; // Varsayılan'ın kayıtlı hızlı erişim siteleri (senkrondaki "quick"; quick.js doldurur)

const isLayoutState = (v) => v && typeof v === 'object' && Array.isArray(v.list)
  && v.list.every((l) => l && typeof l === 'object' && l.id != null && typeof l.name === 'string' && l.layout && typeof l.layout === 'object');
// Bütün betikler çalışmadan (DOMContentLoaded) hazır sayılmaz: savedView settings.js'teki baseLayout'u okur ve depo yanıtı
// settings.js yüklenmeden gelirse "baseLayout is not defined" hatası olur (önizlemede görüldü).
const domReady = new Promise((r) => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', r, { once: true }) : r()));
const layoutsReady = Promise.all([store.get('layouts', null), domReady]).then(async ([v]) => {
  if (isLayoutState(v)) {
    const active = v.list.some((l) => l.id === v.active) ? v.active : null;
    const draft = v.draft && typeof v.draft === 'object' && active === v.active ? v.draft : null;
    layouts = { active, list: v.list, baseBg: v.baseBg || null, draft, auto: v.auto || null };
  }
  // Zamana göre düzen: ayarlar ve hızlı erişim yüklenmeden önce doğru düzen seçilir (sayfa yanlış düzenle bir an görünmesin).
  const target = await scheduleTarget();
  if (target !== undefined) {
    layouts.active = target;
    layouts.draft = null;
    const bg = savedView().bg;
    if (bg) { await store.set('bgMode', bg.mode ?? null); await store.set('bgPick', bg.pick ?? null); }
    await saveLayouts();
    if (typeof loadPhoto === 'function') loadPhoto(); // widgets.js arka planı eski düzenle çizmiş olabilir
  } else if (JSON.stringify(layouts.auto ?? null) !== JSON.stringify((v && v.auto) ?? null)) saveLayouts(); // yalnızca değiştiyse yaz
  return layouts;
});

/* ---------- Zamana göre düzen ----------
   Bir düzenin schedule alanı: { on, from: 'HH:MM', to: 'HH:MM', days: [0-6] } (0 = pazar). from > to ise gece yarısını aşar;
   from = to bütün gün demektir. Zaman penceresine girildiğinde o düzen açılır; çıkıldığında, kullanıcı bu arada elle başka
   düzene geçmediyse önceki düzene dönülür. layouts.auto = { win: penceresi açık düzen, prev: pencereden önceki düzen }.
   Kaydedilmemiş değişiklik varken geçiş yapılmaz (bir sonraki kontrolde yeniden denenir). */
const hm = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
function schedMatch(s, d = new Date()) {
  if (!s || !s.on || !Array.isArray(s.days) || !s.days.length) return false;
  const f = hm(s.from), to = hm(s.to), m = d.getHours() * 60 + d.getMinutes(), day = d.getDay();
  if (f === to) return s.days.includes(day);
  if (f < to) return s.days.includes(day) && m >= f && m < to;
  return m >= f ? s.days.includes(day) : m < to && s.days.includes((day + 6) % 7); // gece yarısını aşan pencere dünkü güne aittir
}
// Geçilecek düzenin id'si (null = Varsayılan) ya da değişiklik yoksa undefined. layouts.auto'yu günceller.
async function scheduleTarget() {
  if (!layouts.list.some((l) => l.schedule && l.schedule.on)) { layouts.auto = null; return undefined; }
  const win = (layouts.list.find((l) => schedMatch(l.schedule)) || { id: null }).id;
  const a = layouts.auto || { win: null, prev: null };
  if (win === a.win) return undefined;
  if (layouts.draft || await isLayoutDirty()) return undefined;
  let target;
  if (win != null) {
    const prev = a.win == null ? (layouts.active === win ? a.prev ?? null : layouts.active) : a.prev;
    layouts.auto = { win, prev };
    target = win;
  } else {
    target = layouts.active === a.win ? a.prev ?? null : undefined; // elle başka düzene geçildiyse ona dokunma
    layouts.auto = { win: null, prev: null };
  }
  if (target != null && !layouts.list.some((l) => l.id === target)) target = null;
  return target === layouts.active ? undefined : target;
}
// Sekme açık kalırsa dakikada bir kontrol edilir.
setInterval(async () => {
  const target = await scheduleTarget();
  if (target === undefined) return;
  layouts.active = target;
  layouts.draft = null;
  await saveLayouts();
  await showSavedView();
}, 60e3);
const activeLayout = () => layouts.list.find((l) => l.id === layouts.active) || null;
const saveLayouts = () => store.set('layouts', layouts);
const pickLayout = (s) => Object.fromEntries(LAYOUT_KEYS.map((k) => [k, structuredClone(s[k])]));
// Anahtar sırasından bağımsız karşılaştırma (cards nesnesi birleştirilince sıra değişebilir).
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const same = (a, b) => stable(a) === stable(b);

// Açık düzenin kayıtlı hâli. Varsayılan için senkrondaki değerler (baseLayout settings.js'te tutulur).
function savedView() {
  const a = activeLayout();
  return a ? { layout: a.layout, quick: a.quick || [], bg: a.bg || null } : { layout: baseLayout, quick: baseQuick, bg: layouts.baseBg };
}
async function currentBg() { return { mode: await store.get('bgMode', null), pick: await store.get('bgPick', null) }; }

// Senkron ayarların üstüne önce açık düzenin kayıtlı alanlarını, sonra taslağı koyar.
// Sonradan eklenen kartlar (kayıtta yoksa) varsayılan değerleriyle gelir.
function withLayout(base) {
  const layers = [activeLayout()?.layout, layouts.draft?.layout].filter(Boolean);
  if (!layers.length) return base;
  const s = structuredClone(base);
  for (const lay of layers) for (const k of LAYOUT_KEYS) {
    if (lay[k] === undefined) continue;
    s[k] = k === 'cards' ? { ...s.cards, ...lay.cards } : structuredClone(lay[k]);
  }
  s.order = sanitizeOrder(s.order);
  return s;
}

// settings.js saveSettings ve quick.js saveQuick çağırır: ekrandaki hâli taslağa yazar.
function noteLayoutDraft(part) {
  const d = layouts.draft || { layout: null, quick: null };
  if (part === 'quick') d.quick = structuredClone(quick); else d.layout = pickLayout(settings);
  const saved = savedView();
  if (d.layout && same(d.layout, pickLayout(withLayoutSaved()))) d.layout = null; // kayıtlı hâlle aynıysa taslak gereksiz
  if (d.quick && same(d.quick, saved.quick)) d.quick = null;
  layouts.draft = d.layout || d.quick ? d : null;
  saveLayouts();
  refreshLayoutUI();
}
// Taslaksız kayıtlı görünüm alanları (karşılaştırma için tam ayar nesnesi).
function withLayoutSaved() {
  const draft = layouts.draft;
  layouts.draft = null;
  try { return withLayout({ ...settings, ...structuredClone(baseLayout) }); } finally { layouts.draft = draft; }
}

async function isLayoutDirty() {
  if (layouts.draft) return true;
  const bg = savedView().bg;
  return !!bg && !same(bg, await currentBg());
}

// Kayıtlı bir hâli ekrana getirir (geçiş ve geri alma). Taslak önceden temizlenmiş olmalı.
async function showSavedView() {
  const v = savedView();
  // Kayıtlı kip boş olabilir (arka plan hiç seçilmemiş: getBgMode varsayılanı kullanır); o da olduğu gibi geri yüklenir.
  if (v.bg) { await store.set('bgMode', v.bg.mode ?? null); await store.set('bgPick', v.bg.pick ?? null); }
  loadBaseSettings(await syncStore.get('settings', null));
  applySettings();
  quick = structuredClone(v.quick || []);
  renderQuick();
  loadPhoto();
  if (!$('settingsPanel').hidden) renderBgPanel();
  refreshLayoutUI();
}

async function saveLayout() {
  const cur = { layout: pickLayout(settings), quick: structuredClone(quick), bg: await currentBg() };
  const a = activeLayout();
  if (a) Object.assign(a, cur);
  else {
    // Varsayılan: senkrona yazılır.
    baseLayout = cur.layout;
    baseQuick = cur.quick;
    layouts.baseBg = cur.bg;
    syncStore.set('settings', settings);
    const ok = await syncStore.set('quick', quick);
    $('quickState').textContent = ok === false ? t('quick.saveFail') : ''; // senkron sınırı aşıldıysa kartta görünür
  }
  layouts.draft = null;
  await saveLayouts();
  refreshLayoutUI();
}
// Farklı kaydet: ekrandaki hâlden yeni düzen; açık düzenin kayıtlı hâli olduğu gibi kalır.
async function saveLayoutAs() {
  const v = await openDialog({ title: t('lay.saveAsTitle'), message: t('lay.saveAsMsg'),
    fields: [{ key: 'name', label: t('dlg.name'), placeholder: t('lay.namePh') }], okText: t('common.save') });
  if (!v || !v.name) return;
  const l = { id: Date.now(), name: v.name, layout: pickLayout(settings), quick: structuredClone(quick), bg: await currentBg() };
  layouts.list.push(l);
  layouts.active = l.id;
  layouts.draft = null;
  await saveLayouts();
  refreshLayoutUI();
}
async function revertLayout() {
  layouts.draft = null;
  await saveLayouts();
  await showSavedView();
}
async function switchLayout(id) {
  id = id ?? null;
  if (id === layouts.active) return;
  if (await isLayoutDirty()) {
    const name = activeLayout()?.name || t('lay.default');
    const ok = await openDialog({ title: t('lay.unsavedTitle'), message: t('lay.unsavedMsg', { name }), okText: t('lay.discard'), danger: true });
    if (!ok) { refreshLayoutUI(); return; } // seçim kutusu eski değerine dönsün
  }
  layouts.active = id;
  layouts.draft = null;
  await saveLayouts();
  await showSavedView();
}
async function renameLayout() {
  const l = activeLayout();
  if (!l) return;
  const v = await openDialog({ title: t('lay.rename'), fields: [{ key: 'name', label: t('dlg.name'), value: l.name, placeholder: t('lay.namePh') }] });
  if (!v || !v.name || v.name === l.name) return;
  l.name = v.name;
  await saveLayouts();
  refreshLayoutUI();
}
async function deleteLayout() {
  const l = activeLayout();
  if (!l) return;
  const ok = await openDialog({ title: t('lay.delete'), message: t('lay.deleteMsg', { name: l.name }), okText: t('common.delete'), danger: true });
  if (!ok) return;
  layouts.list = layouts.list.filter((x) => x !== l);
  layouts.active = null;
  layouts.draft = null;
  await saveLayouts();
  await showSavedView();
}

// Görünüm sekmesindeki düzen satırı, kaydedilmemiş değişiklik çubuğu ve sağ üstteki düzen düğmesi.
let layUiGen = 0;
async function refreshLayoutUI() {
  const gen = ++layUiGen;
  const dirty = await isLayoutDirty();
  if (gen !== layUiGen) return;
  const a = activeLayout();
  const name = a ? a.name : t('lay.default');
  const sel = $('laySel');
  sel.replaceChildren(el('option', { value: '', text: t('lay.default') }), ...layouts.list.map((l) => el('option', { value: String(l.id), text: l.name })));
  sel.value = a ? String(a.id) : '';
  $('layRen').disabled = !a;
  $('layDel').disabled = !a;
  renderSchedule(a);
  $('layDirty').hidden = !dirty;
  const btn = $('layBtn');
  btn.textContent = '▦ ' + name + (dirty ? ' •' : '');
  btn.title = dirty ? t('lay.unsaved') : t('lay.switch');
}

// Görünüm sekmesinde açık düzenin zaman ayarı. Ad gibi düzenin bilgisidir: taslağa girmez, hemen kaydedilir.
const schedDayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
function renderSchedule(a) {
  const box = $('laySched');
  box.hidden = !a;
  if (!a) { box.replaceChildren(); return; }
  const s = a.schedule || { on: false, from: '09:00', to: '18:00', days: [1, 2, 3, 4, 5] };
  const save = () => {
    a.schedule = s;
    if (s.on && schedMatch(s)) layouts.auto = { win: a.id, prev: (layouts.auto && layouts.auto.prev) ?? null }; // şu an içindeyiz: hemen geri geçmesin
    saveLayouts();
    renderSchedule(a);
  };
  const on = el('input', { type: 'checkbox' });
  on.checked = !!s.on;
  on.addEventListener('change', () => { s.on = on.checked; save(); });
  const time = (k) => {
    const i = el('input', { type: 'time', class: 'set-input lay-time', value: s[k], 'aria-label': t('lay.sched.' + k) });
    i.addEventListener('change', () => { if (/^\d{2}:\d{2}$/.test(i.value)) { s[k] = i.value; save(); } });
    i.disabled = !s.on;
    return i;
  };
  // Pazartesiden başlayan gün düğmeleri.
  const days = [1, 2, 3, 4, 5, 6, 0].map((d) => {
    const ref = new Date(2024, 0, 7 + d); // 7 Ocak 2024 pazar
    const b = el('button', { type: 'button', class: 'lay-dayb' + (s.days.includes(d) ? ' on' : ''), 'aria-pressed': String(s.days.includes(d)), text: schedDayFmt.format(ref) });
    b.disabled = !s.on;
    b.addEventListener('click', () => { s.days = s.days.includes(d) ? s.days.filter((x) => x !== d) : [...s.days, d]; save(); });
    return b;
  });
  box.replaceChildren(
    el('label', { class: 'set-toggle' }, on, el('span', { text: t('lay.sched.on') })),
    el('div', { class: 'lay-sched-row' }, time('from'), el('span', { class: 'muted', text: '–' }), time('to'), el('span', { class: 'lay-days' }, ...days)),
    el('small', { class: 'muted', text: s.on && schedMatch(s) ? t('lay.sched.now') : t('lay.sched.help') }));
}

$('laySel').addEventListener('change', (e) => {
  const id = e.target.value ? layouts.list.find((l) => String(l.id) === e.target.value)?.id : null;
  switchLayout(id);
});
$('layRen').addEventListener('click', renameLayout);
$('layDel').addEventListener('click', deleteLayout);
$('laySave').addEventListener('click', saveLayout);
$('laySaveAs').addEventListener('click', saveLayoutAs);
$('laySaveAs2').addEventListener('click', saveLayoutAs);
$('layRevert').addEventListener('click', revertLayout);
$('layBtn').addEventListener('click', async (e) => {
  e.stopPropagation(); // manage.js'teki "dışarı tıklayınca menüyü kapat" dinleyicisi aynı tıklamayla kapatmasın
  if (!$('ctx').hidden) { closeMenu(); return; }
  const r = e.currentTarget.getBoundingClientRect();
  const dirty = await isLayoutDirty();
  const items = [null, ...layouts.list].map((l) => ({
    label: ((l ? l.id : null) === layouts.active ? '✓ ' : ' ') + (l ? l.name : t('lay.default')),
    run: () => switchLayout(l ? l.id : null),
  }));
  const acts = [];
  if (dirty) acts.push({ label: t('common.save'), run: saveLayout }, { label: t('lay.revert'), run: revertLayout });
  acts.push({ label: t('lay.saveAs'), run: saveLayoutAs }, { label: t('lay.manage'), run: () => { toggleSettings(true); setSetTab('look'); } });
  openMenu(r.left, r.bottom + 6, [...items, '-', ...acts]);
});
// Arka plan başka bir sekmede değişirse (aynı cihaz) düğmedeki • işareti güncellensin.
if (isExt) ext.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.bgMode || ch.bgPick)) refreshLayoutUI(); });

layoutsReady.then(async () => {
  // Varsayılan'ın arka planı henüz kaydedilmemişse (ilk kullanım) şu anki arka plan kayıtlı sayılır.
  if (!layouts.active && !layouts.baseBg) { layouts.baseBg = await currentBg(); saveLayouts(); }
  refreshLayoutUI();
});
