'use strict';

/* =========================================================
   Küçük yardımcılar
   ========================================================= */
const $ = (id) => document.getElementById(id);
// Firefox'ta "browser" (söz veren/promise tabanlı), Chrome'da "chrome" nesnesi kullanılır; kodun geri kalanı "ext" üzerinden çalışır.
const ext = (typeof browser !== 'undefined' && browser.runtime) ? browser : (typeof chrome !== 'undefined' ? chrome : undefined);
const isExt = !!(ext && ext.runtime && ext.runtime.id);
const isFirefox = typeof browser !== 'undefined' && /Firefox\//.test(navigator.userAgent);
// Sade mod 3.3'te kaldırıldı (yerini düzenler aldı); eski tercih silinir.
try { localStorage.removeItem('zen'); } catch { /* depolama kapalı */ }

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) n.append(c);
  return n;
}
// Kodun içinde sabit duran SVG simgelerini öğeye çevirir (innerHTML yerine DOMParser: Firefox incelemesi bunu ister).
const svgParser = new DOMParser();
function svg(markup) {
  const doc = svgParser.parseFromString(markup.trim().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '), 'image/svg+xml');
  return document.importNode(doc.documentElement, true);
}
const CHEVRON = '<svg class="chev" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>';
const FOLDER = '<svg class="folder-ic" viewBox="0 0 24 24"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';

// Kalıcı ayarlar: eklentide ext.storage, önizlemede localStorage.
const store = {
  async get(key, def) {
    try {
      if (isExt) { const r = await ext.storage.local.get(key); return r[key] ?? def; }
      const v = localStorage.getItem(key); return v == null ? def : JSON.parse(v);
    } catch { return def; }
  },
  async set(key, val) {
    try {
      if (isExt) await ext.storage.local.set({ [key]: val });
      else localStorage.setItem(key, JSON.stringify(val));
    } catch { /* depolama yoksa sessizce geç */ }
  },
};

const GLOBE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#8a8f98" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>');
function favicon(url) {
  // Chrome: tarayıcının kendi simge önbelleği (dışarıya istek gitmez). Firefox'ta bu yok: DuckDuckGo simge servisi (yalnızca alan adı gider).
  if (isExt && !isFirefox) return ext.runtime.getURL('/_favicon/') + '?pageUrl=' + encodeURIComponent(url) + '&size=32';
  let host = '';
  try { host = new URL(url).hostname; } catch { return GLOBE; }
  return host ? 'https://icons.duckduckgo.com/ip3/' + host + '.ico' : GLOBE;
}
function favImg(url, cls = 'fav') {
  const img = el('img', { class: cls, src: favicon(url), alt: '', loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => { if (img.src !== GLOBE) img.src = GLOBE; }, { once: true });
  return img;
}

// Dilden bağımsız arama: küçük harf + aksanları sil ("musteri" → "Müşteri", "cafe" → "Café" bulur).
// Türkçe noktasız ı ve İ ayrıca düzeltilir; diğer harfler Unicode ayrıştırmasıyla sadeleşir.
function norm(s) {
  return (s || '').replace(/İ/g, 'I').toLowerCase().replace(/ı/g, 'i')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } }

/* =========================================================
   Saat ve tarih
   ========================================================= */
const fmtDate = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
function tick() {
  const d = new Date();
  const h = d.getHours();
  $('hm').textContent = String(h).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  $('sec').textContent = String(d.getSeconds()).padStart(2, '0');
  $('date').textContent = fmtDate.format(d);
  $('greet').textContent = t(h < 5 ? 'greet.night' : h < 12 ? 'greet.morning' : h < 18 ? 'greet.afternoon' : h < 22 ? 'greet.evening' : 'greet.night');
}
tick();
setInterval(tick, 1000);

/* =========================================================
   Yer imleri
   ========================================================= */
let allLinks = [];   // arama dizini: {id, title, url, path}
let topFolders = []; // yer imi çubuğundaki klasörler
let rootLinks = [];  // çubukta doğrudan duran bağlantılar
let clicks = {};     // url → tıklama sayısı
let barId = '1';     // yeni öğelerin eklendiği yer imi çubuğu klasörü

async function getBarChildren() {
  if (isExt && ext.bookmarks) {
    const [root] = await ext.bookmarks.getTree();
    // Yeni Chrome sürümlerinde hem yerel hem hesap (senkron) yer imi çubuğu olabilir; ikisini birleştir.
    const bars = (root.children || []).filter((n) => n.folderType === 'bookmarks-bar' || n.id === '1' || n.id === 'toolbar_____');
    // Hesap (senkron) çubuğu varsa yeni öğeler oraya eklensin; yoksa yerel çubuğa.
    const main = bars.find((b) => b.syncing) || bars[0];
    if (main) barId = main.id;
    return stripSeparators(bars.flatMap((b) => b.children || []));
  }
  if (window.__PREVIEW_BAR__) return window.__PREVIEW_BAR__; // yalnızca tarayıcıda önizleme için
  return [];
}

// Firefox yer imlerinde ayraçlar da düğüm olarak gelir (type: 'separator'); klasör sanılmasınlar diye atılır.
function stripSeparators(nodes) {
  return nodes.filter((n) => n.type !== 'separator').map((n) => (n.children ? { ...n, children: stripSeparators(n.children) } : n));
}
function countLinks(n) { return n.url ? 1 : (n.children || []).reduce((a, c) => a + countLinks(c), 0); }

function indexLinks(nodes, path) {
  for (const n of nodes) {
    if (n.url) allLinks.push({ id: n.id, title: n.title || hostOf(n.url), url: n.url, path: path.join(' › ') });
    else indexLinks(n.children || [], [...path, n.title]);
  }
}

function trackClick(url) {
  clicks[url] = (clicks[url] || 0) + 1;
  store.set('clicks', clicks);
}

// "Project" klasöründe "Project DEV" → "DEV". Ön ek atılınca geriye bir şey kalmıyorsa tam ad kalır.
function stripPrefix(title, prefix) {
  if (!title || !prefix || !norm(title).startsWith(norm(prefix))) return title;
  const rest = title.slice(prefix.length).replace(/^[\s\-–—|:·_/]+/, '');
  return rest || title;
}

/* ---------------------------------------------------------
   Kenar çubuğu içinde klasör gezinmesi (telefondaki dosya uygulamaları gibi).
   Klasöre tıklayınca kenar çubuğu o klasörün içeriğine geçer; geri düğmesi,
   Backspace, Esc ya da Alt+← bir üst klasöre döner. navStack: açık klasörlerin id'leri.
   --------------------------------------------------------- */
let navStack = [];
let byId = new Map();    // id → klasör düğümü
let nodeById = new Map(); // id → her düğüm (klasör ya da bağlantı); yönetim menüsü ve sürükle-bırak için

function indexFolders(nodes, parentId = barId) {
  nodes.forEach((n, i) => {
    // Önizleme verisinde parentId/index yok; Chrome'un verdiği değer varsa o kullanılır.
    if (n.parentId == null) n.parentId = parentId;
    if (n.index == null) n.index = i;
    nodeById.set(n.id, n);
    if (!n.url) { byId.set(n.id, n); indexFolders(n.children || [], n.id); }
  });
}
// Kenar çubuğunda şu an açık klasör (kökteyse yer imi çubuğu).
function currentFolderId() { return navStack.length ? navStack[navStack.length - 1] : barId; }

function folderRow(f) {
  const b = el('button', { class: 'side-item', 'data-id': f.id, draggable: 'true', title: f.title || t('bm.untitledFolder') },
    svg(FOLDER), el('span', { class: 'name', text: f.title || t('bm.untitledFolder') }),
    el('small', { text: String(countLinks(f)) }), svg(CHEVRON));
  b.addEventListener('click', () => openFolder(f.id));
  return b;
}

function linkRow(n, prefix) {
  const a = el('a', { class: 'side-item', 'data-id': n.id, draggable: 'true', href: n.url, title: (n.title ? n.title + '\n' : '') + n.url },
    favImg(n.url), el('span', { class: 'name', text: stripPrefix(n.title, prefix) || hostOf(n.url) }));
  a.addEventListener('click', () => trackClick(n.url));
  a.addEventListener('auxclick', (e) => { if (e.button === 1) trackClick(n.url); });
  return a;
}

function openFolder(id) {
  // Filtre sonuçlarından açılınca klasörün tam yolu kurulur ve filtre kapanır.
  if ($('bmFilter').value.trim()) { clearBmFilter(); navStack = ancestorIds(id); }
  navStack.push(id); renderNav('forward');
}
function goBack() { if (!navStack.length) return false; navStack.pop(); renderNav('back'); return true; }
function goTo(depth) { navStack = navStack.slice(0, depth); renderNav('back'); }
$('sideBack').addEventListener('click', goBack);

function renderNav(dir) {
  // Yer imleri değiştiyse artık olmayan klasörleri yığından at.
  while (navStack.length && !byId.has(navStack[navStack.length - 1])) navStack.pop();
  const atRoot = navStack.length === 0;
  const filtering = !!$('bmFilter').value.trim(); // filtre doluyken yalnızca arama görünümü açık kalır
  $('sideRoot').hidden = filtering || !atRoot;
  $('sideFolder').hidden = filtering || atRoot;
  const view = atRoot ? $('sideRoot') : $('sideFolder');

  if (!atRoot) {
    const f = byId.get(navStack[navStack.length - 1]);
    const parent = navStack.length > 1 ? byId.get(navStack[navStack.length - 2]).title : t('tab.bm');
    $('sideBackLabel').textContent = parent || t('bm.untitled');
    // Yol: üst klasörlere tıklayınca doğrudan oraya döner.
    const crumbs = [];
    navStack.slice(0, -1).forEach((id, i) => {
      const c = el('button', { text: byId.get(id).title || t('bm.untitled') });
      c.addEventListener('click', () => goTo(i + 1));
      crumbs.push(c, el('span', { text: '›' }));
    });
    $('sideCrumb').replaceChildren(...crumbs);
    $('sideCrumb').hidden = navStack.length < 2;
    $('sideTitle').textContent = f.title || t('bm.untitledFolder');
    $('sideCount').textContent = tn('bm.links', countLinks(f));

    const kids = f.children || [];
    const folders = kids.filter((c) => !c.url);
    const links = kids.filter((c) => c.url);
    const items = [...folders.map((c) => { const r = folderRow(c); if (!countLinks(c)) r.classList.add('is-empty'); return r; }),
      ...links.map((n) => linkRow(n, f.title))];
    if (folders.length && links.length) items.splice(folders.length, 0, el('div', { class: 'side-sep' }));
    if (!items.length) items.push(el('div', { class: 'side-empty', text: t('bm.emptyFolder') }));
    $('sideItems').replaceChildren(...items);
  }

  if (dir) {
    view.classList.remove('slide-forward', 'slide-back'); void view.offsetWidth;
    view.classList.add(dir === 'forward' ? 'slide-forward' : 'slide-back');
    $('side').scrollTop = 0;
    // Klavyeyle gezenler için odağı ilk öğeye taşı (fareyle tıklayınca odak halkası görünmez).
    const first = view.querySelector('.side-item');
    if (first) first.focus({ preventScroll: true });
  }
}

function renderSidebar() {
  $('folders').replaceChildren(...topFolders.map(folderRow));
  renderBmSearch(); // filtre boşsa klasör görünümünü çizer; doluysa sonuçları tazeler
}

/* ---------------------------------------------------------
   Kenar çubuğu filtresi: bütün yer imi çubuğunda klasör ve bağlantı arar.
   Puanlama ortadaki aramayla aynı (score, highlight). Sonuçlar data-id taşıdığı için
   sağ tık menüsü çalışır; düz listede sıra anlamsız olduğundan sürüklenemez.
   --------------------------------------------------------- */
const bmFilter = $('bmFilter');
function clearBmFilter() { bmFilter.value = ''; $('sideSearch').hidden = true; }

// Klasörün üst klasör id'leri, kökten başlayarak (yer imi çubuğunun kendisi hariç).
function ancestorIds(id) {
  const ids = [];
  for (let n = nodeById.get(nodeById.get(id)?.parentId); n; n = nodeById.get(n.parentId)) ids.unshift(n.id);
  return ids;
}

function searchRow(item, terms) {
  const isFolder = !item.url;
  const row = el(isFolder ? 'button' : 'a', { class: 'side-item side-hit', 'data-id': item.id, title: item.path ? item.path + '\n' + (item.url || item.title) : (item.url || item.title) },
    isFolder ? svg(FOLDER) : favImg(item.url),
    el('span', { class: 'hit-text' },
      el('span', { class: 'name' }, highlight(item.title, terms)),
      el('small', { class: 'hit-path', text: item.path || (isFolder ? t('bm.bar') : hostOf(item.url)) })));
  if (isFolder) {
    row.addEventListener('click', () => openFolder(item.id));
  } else {
    row.href = item.url;
    row.addEventListener('click', () => trackClick(item.url));
    row.addEventListener('auxclick', (e) => { if (e.button === 1) trackClick(item.url); });
  }
  return row;
}

function renderBmSearch() {
  const raw = bmFilter.value.trim();
  $('sideSearch').hidden = !raw;
  if (!raw) { renderNav(); return; }
  $('sideRoot').hidden = true;
  $('sideFolder').hidden = true;
  const terms = norm(raw).split(/\s+/).filter(Boolean);
  const folders = [...byId.values()].map((f) => ({ id: f.id, title: f.title || t('bm.untitledFolder'), url: '',
    path: ancestorIds(f.id).map((i) => byId.get(i)?.title || t('bm.untitled')).join(' › ') }));
  const hits = [...folders, ...allLinks].map((x) => [x, score(x, terms)]).filter((x) => x[1] > 0)
    .sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  const shown = hits.slice(0, 100);
  $('searchCount').textContent = hits.length === 0 ? t('bm.noMatches')
    : hits.length > shown.length ? t('bm.someOf', { shown: shown.length, total: hits.length }) : tn('bm.matches', hits.length);
  $('searchItems').replaceChildren(...(shown.length ? shown.map((x) => searchRow(x, terms))
    : [el('div', { class: 'side-empty', text: t('search.nothingFound', { q: raw }) })]));
}

bmFilter.addEventListener('input', renderBmSearch);
bmFilter.addEventListener('keydown', (e) => {
  const first = $('searchItems').querySelector('.side-item');
  if (e.key === 'Escape') {
    e.preventDefault(); e.stopPropagation();
    if (bmFilter.value) { bmFilter.value = ''; renderBmSearch(); } else bmFilter.blur();
  } else if (e.key === 'ArrowDown' && first && !$('sideSearch').hidden) {
    e.preventDefault(); first.focus();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const newTab = e.ctrlKey || e.metaKey;
    if (first && !$('sideSearch').hidden) {
      if (first.tagName === 'A') { trackClick(first.href); openUrl(first.href, newTab); }
      else first.click();
    } else if (bmFilter.value.trim()) webSearch(bmFilter.value.trim(), newTab);
  }
});

// Kenar çubuğunun üstü: çubukta doğrudan duran bağlantılar + en az iki kez açılan yer imleri.
function renderFrequent() {
  const known = new Map(allLinks.map((l) => [l.url, l]));
  const picked = new Map();
  for (const n of rootLinks) picked.set(n.url, { title: n.title || hostOf(n.url), url: n.url });
  Object.entries(clicks)
    .filter(([u, c]) => c >= 2 && known.has(u))
    .sort((a, b) => b[1] - a[1])
    .forEach(([u]) => { if (picked.size < 8 && !picked.has(u)) picked.set(u, known.get(u)); });

  $('frequentWrap').hidden = picked.size === 0;
  $('frequent').replaceChildren(...[...picked.values()].map((l) => {
    const a = el('a', { class: 'side-item', href: l.url, title: l.title + '\n' + l.url },
      favImg(l.url), el('span', { class: 'name', text: l.title }));
    a.addEventListener('click', () => trackClick(l.url));
    return a;
  }));
}

async function loadBookmarks() {
  const bar = await getBarChildren();
  topFolders = bar.filter((n) => !n.url);
  rootLinks = bar.filter((n) => n.url);
  allLinks = [];
  indexLinks(bar, []);
  byId = new Map();
  nodeById = new Map();
  indexFolders(bar);
  barNodes = bar;
  closeBmPop(); // açık menü eski ağacı gösteriyor olabilir
  renderSidebar();
  renderFrequent();
}

/* ---------------------------------------------------------
   Kenar çubuğu gizliyken yer imi menüsü: "☰ Kenar çubuğu" düğmesinin yanındaki düğme,
   yer imi çubuğunu iç içe açılan bir menü olarak gösterir. Klasörün üzerine gelince ya da
   tıklayınca alt menü yanında açılır. Klavye: ↑↓ gezin, → / Enter klasörü aç, ← / Esc geri,
   harf tuşu o harfle başlayan öğeye gider. Bağlantılar gerçek <a> olduğu için orta tık,
   Ctrl+tık ve tarayıcının sağ tık menüsü olduğu gibi çalışır.
   --------------------------------------------------------- */
let barNodes = [];  // yer imi çubuğunun kendi sırasıyla öğeleri
let popLevels = []; // açık menü panelleri; 0 = kök
let popTimer;
const popNode = new WeakMap(); // menü satırı → yer imi düğümü
const bmPopBtn = $('bmPopBtn');

function closePopFrom(depth) {
  popLevels.splice(depth).forEach((p) => p.remove());
  const parent = popLevels[depth - 1];
  const row = parent && parent.querySelector('.bm-pop-item.open');
  if (row) { row.classList.remove('open'); row.setAttribute('aria-expanded', 'false'); }
}
function closeBmPop(focusBtn) {
  clearTimeout(popTimer);
  if (!popLevels.length) return;
  closePopFrom(0);
  bmPopBtn.setAttribute('aria-expanded', 'false');
  if (focusBtn) bmPopBtn.focus();
}

function popRow(n, depth) {
  let row;
  if (n.url) {
    row = el('a', { class: 'bm-pop-item', role: 'menuitem', tabindex: '-1', href: n.url, title: (n.title ? n.title + '\n' : '') + n.url },
      favImg(n.url), el('span', { class: 'name', text: n.title || hostOf(n.url) }));
    row.addEventListener('click', (e) => { trackClick(n.url); if (!e.ctrlKey && !e.metaKey && !e.shiftKey) closeBmPop(); });
    row.addEventListener('auxclick', (e) => { if (e.button === 1) trackClick(n.url); });
  } else {
    const name = n.title || t('bm.untitledFolder');
    row = el('button', { class: 'bm-pop-item', role: 'menuitem', tabindex: '-1', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: name },
      svg(FOLDER), el('span', { class: 'name', text: name }), svg(CHEVRON));
    row.addEventListener('click', () => { clearTimeout(popTimer); openPopFolder(row, n, depth + 1, false); });
  }
  // Üzerine gelince kısa gecikmeyle klasörü aç ya da açık alt menüyü kapat; çapraz geçişte menü titremesin.
  row.addEventListener('mouseenter', () => {
    row.focus({ preventScroll: true });
    clearTimeout(popTimer);
    popTimer = setTimeout(() => (n.url ? closePopFrom(depth + 1) : openPopFolder(row, n, depth + 1, false)), 160);
  });
  popNode.set(row, n);
  return row;
}

function buildPopPanel(nodes, depth) {
  const p = el('div', { class: 'ctx bm-pop', role: 'menu' });
  const folders = nodes.filter((c) => !c.url);
  const links = nodes.filter((c) => c.url);
  // Sıra kenar çubuğuyla aynı: önce klasörler, sonra bağlantılar.
  const rows = [...folders.map((c) => popRow(c, depth)), ...links.map((c) => popRow(c, depth))];
  if (folders.length && links.length) rows.splice(folders.length, 0, el('div', { class: 'ctx-sep' }));
  if (!rows.length) rows.push(el('div', { class: 'bm-pop-empty', text: t('bmpop.empty') }));
  p.replaceChildren(...rows);
  p.addEventListener('keydown', (e) => popKey(e, p, depth));
  p.addEventListener('scroll', () => closePopFrom(depth + 1));
  document.body.append(p);
  popLevels[depth] = p;
  return p;
}

function placePop(p, x, y, flipX) {
  const r = p.getBoundingClientRect();
  // Sağa sığmazsa üst menünün soluna aç; aşağı taşarsa yukarı kaydır.
  const left = x + r.width > innerWidth - 8 ? Math.max(8, flipX - r.width) : x;
  p.style.left = left + 'px';
  p.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}

function openPopFolder(row, n, depth, focusFirst) {
  const first = () => { const f = popLevels[depth] && popLevels[depth].querySelector('.bm-pop-item'); if (f) f.focus(); };
  if (popLevels[depth] && popLevels[depth].dataset.for === n.id) { if (focusFirst) first(); return; }
  closePopFrom(depth);
  row.classList.add('open'); row.setAttribute('aria-expanded', 'true');
  const p = buildPopPanel(stripSeparators(n.children || []), depth);
  p.dataset.for = n.id;
  const rr = row.getBoundingClientRect();
  const pr = popLevels[depth - 1].getBoundingClientRect();
  placePop(p, pr.right + 2, rr.top - 5, pr.left - 2);
  if (focusFirst) first();
}

function popKey(e, p, depth) {
  e.stopPropagation(); // sayfanın genel kısayolları (harfle aramaya yazma, Backspace ile geri) devreye girmesin
  const rows = [...p.querySelectorAll('.bm-pop-item')];
  const cur = rows.indexOf(document.activeElement);
  const row = rows[cur];
  const node = row && !row.href ? popNode.get(row) : null;
  const back = () => {
    if (!depth) { closeBmPop(true); return; }
    const parentRow = popLevels[depth - 1].querySelector('.bm-pop-item.open');
    closePopFrom(depth);
    if (parentRow) parentRow.focus();
  };
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = cur < 0 ? (step > 0 ? 0 : rows.length - 1) : (cur + step + rows.length) % rows.length;
    if (rows.length) rows[next].focus();
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault(); if (rows.length) rows[e.key === 'Home' ? 0 : rows.length - 1].focus();
  } else if ((e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') && node) {
    e.preventDefault(); clearTimeout(popTimer); openPopFolder(row, node, depth + 1, true);
  } else if (e.key === 'ArrowLeft' || e.key === 'Escape') {
    e.preventDefault(); back();
  } else if (e.key === 'Tab') {
    closeBmPop();
  } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && /\S/.test(e.key)) {
    // Harf tuşu: o harfle başlayan bir sonraki öğeye git.
    const k = norm(e.key);
    const order = [...rows.slice(cur + 1), ...rows.slice(0, cur + 1)];
    const hit = order.find((r) => norm(r.querySelector('.name').textContent).startsWith(k));
    if (hit) hit.focus();
  }
}


bmPopBtn.addEventListener('click', (e) => {
  if (popLevels.length) { closeBmPop(); return; }
  const p = buildPopPanel(barNodes, 0);
  const r = bmPopBtn.getBoundingClientRect();
  placePop(p, r.left, r.bottom + 6, r.left);
  bmPopBtn.setAttribute('aria-expanded', 'true');
  if (e.detail === 0) { const f = p.querySelector('.bm-pop-item'); if (f) f.focus(); } // klavyeyle açıldıysa
});
bmPopBtn.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' || !popLevels.length) return;
  e.preventDefault(); e.stopPropagation();
  const f = popLevels[0].querySelector('.bm-pop-item'); if (f) f.focus();
});
document.addEventListener('mousedown', (e) => { if (!e.target.closest('.bm-pop') && !e.target.closest('#bmPopBtn')) closeBmPop(); });
window.addEventListener('blur', () => closeBmPop());
window.addEventListener('resize', () => closeBmPop());

/* =========================================================
   Arama
   ========================================================= */
const q = $('q');
const resultsEl = $('results');
let results = [];
let active = 0;

function score(link, terms) {
  const t = norm(link.title), u = norm(link.url), p = norm(link.path);
  let s = 0;
  for (const term of terms) {
    if (t.startsWith(term)) s += 30;
    else if (t.split(/[\s\-|·:/]+/).some((w) => w.startsWith(term))) s += 20;
    else if (t.includes(term)) s += 12;
    else if (hostOf(u).includes(term)) s += 8;
    else if (p.includes(term)) s += 5;
    else if (u.includes(term)) s += 3;
    else return 0; // her kelime bir yerde geçmeli
  }
  return s + Math.min(clicks[link.url] || 0, 10); // sık açtıkların biraz öne çıkar
}

function highlight(text, terms) {
  // Normalleştirilmiş metinde eşleşen aralıkları bulup <mark> ile sar (uzunluk korunur).
  const n = norm(text);
  if (n.length !== text.length) return document.createTextNode(text);
  const marks = new Array(text.length).fill(false);
  for (const term of terms) { let i = n.indexOf(term); if (i >= 0) for (let k = i; k < i + term.length; k++) marks[k] = true; }
  const frag = document.createDocumentFragment();
  let i = 0;
  while (i < text.length) {
    let j = i; while (j < text.length && marks[j] === marks[i]) j++;
    const part = text.slice(i, j);
    frag.append(marks[i] ? el('mark', { text: part }) : part);
    i = j;
  }
  return frag;
}

// Açık sekmeler: arama kutusuna odaklanınca alınır (başlık ve adres için "tabs" izni gerekir).
let openTabs = [];
async function refreshTabs() {
  if (!isExt || !ext.tabs) return;
  try {
    const me = await ext.tabs.getCurrent();
    openTabs = (await ext.tabs.query({}))
      .filter((t) => t.url && (!me || t.id !== me.id))
      .map((t) => ({ kind: 'tab', tabId: t.id, windowId: t.windowId, title: t.title || hostOf(t.url), url: t.url, path: '' }));
  } catch { openTabs = []; }
}
async function switchToTab(r) {
  await ext.tabs.update(r.tabId, { active: true });
  await ext.windows.update(r.windowId, { focused: true });
}

function resultRow(l, i, terms) {
  const isTab = l.kind === 'tab';
  const a = el('a', { href: l.url },
    favImg(l.url),
    el('div', { class: 'r-text' },
      el('div', { class: 'r-title' }, highlight(l.title, terms)),
      el('div', { class: 'r-path', text: (l.path ? l.path + '  ·  ' : '') + hostOf(l.url) })),
    isTab ? el('span', { class: 'r-badge', text: t('search.switchTab') }) : null);
  a.addEventListener('click', (e) => {
    if (isTab) { e.preventDefault(); switchToTab(l); } else trackClick(l.url);
  });
  const li = el('li', { role: 'option', class: i === active ? 'active' : null }, a);
  li.addEventListener('mousemove', () => setActive(i));
  return li;
}

function renderResults() {
  const raw = q.value.trim();
  if (!raw) { resultsEl.hidden = true; return; }
  if (raw.startsWith('>') && typeof renderPalette === 'function') { renderPalette(raw.slice(1)); return; } // komut paleti (palette.js)
  const terms = norm(raw).split(/\s+/).filter(Boolean);
  const rank = (list, max) => list.map((l) => [l, score(l, terms)]).filter((x) => x[1] > 0)
    .sort((a, b) => b[1] - a[1]).slice(0, max).map((x) => x[0]);
  const tabs = rank(openTabs, 5);
  const bms = rank(allLinks, 40).map((l) => ({ kind: 'bm', ...l }));
  // Listenin sonunda her zaman "web'de ara" satırı; eşleşme yoksa tek satır o olur ve Enter onu seçer.
  results = [...tabs, ...bms, { kind: 'web', q: raw }];
  active = 0;
  const rows = [];
  let i = 0;
  if (tabs.length) { rows.push(el('li', { class: 'r-head', text: t('search.openTabs') })); tabs.forEach((l) => rows.push(resultRow(l, i++, terms))); }
  if (bms.length) { if (tabs.length) rows.push(el('li', { class: 'r-head', text: t('tab.bm') })); bms.forEach((l) => rows.push(resultRow(l, i++, terms))); }
  rows.push(webRow(raw, i));
  resultsEl.replaceChildren(...rows);
  resultsEl.hidden = false;
}
const SEARCH_IC = '<svg class="fav r-web-ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
function webRow(raw, i) {
  const a = el('a', { href: '#' }, svg(SEARCH_IC),
    el('div', { class: 'r-text' }, el('div', { class: 'r-title', text: t('search.web', { q: raw }) })));
  a.addEventListener('click', (e) => { e.preventDefault(); webSearch(raw, e.ctrlKey || e.metaKey); });
  a.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); webSearch(raw, true); } });
  const li = el('li', { role: 'option', class: 'r-web' + (i === active ? ' active' : '') }, a);
  li.addEventListener('mousemove', () => setActive(i));
  return li;
}
// Arama motorları (Ayarlar → Bölge). 'browser': tarayıcının seçtiği motor (search izni; uyarı göstermez).
// Firefox kullanıcı hareketi istediği için tuş/tıklama işleyicisinin içinde, beklemeden çağrılır.
// Önizlemede (eklenti API'si yok) Google'a düşer.
const ENGINES = {
  browser: null,
  google: 'https://www.google.com/search?q=%s',
  duckduckgo: 'https://duckduckgo.com/?q=%s',
  bing: 'https://www.bing.com/search?q=%s',
  ecosia: 'https://www.ecosia.org/search?q=%s',
  custom: null,
};
const validEngineUrl = (u) => /^https?:\/\/\S+$/i.test(String(u || '').trim()) && String(u).includes('%s');
function webSearch(text, newTab) {
  const s = typeof settings !== 'undefined' ? settings : {};
  const tpl = s.engine === 'custom' ? (validEngineUrl(s.engineUrl) ? s.engineUrl.trim() : null) : ENGINES[s.engine];
  if (tpl) { openUrl(tpl.replace(/%s/g, encodeURIComponent(text)), newTab); return; }
  const fallback = () => openUrl('https://www.google.com/search?q=' + encodeURIComponent(text), newTab);
  if (!(ext && ext.search && ext.search.query)) { fallback(); return; }
  try {
    const p = ext.search.query({ text, disposition: newTab ? 'NEW_TAB' : 'CURRENT_TAB' });
    if (p && p.catch) p.catch((err) => { console.warn('[new-tab] search', err); fallback(); });
  } catch (err) { console.warn('[new-tab] search', err); fallback(); }
}
function setActive(i) {
  const items = resultsEl.querySelectorAll('li[role=option]');
  if (!items.length) return;
  active = (i + items.length) % items.length;
  items.forEach((li, k) => li.classList.toggle('active', k === active));
  items[active].scrollIntoView({ block: 'nearest' });
}
function openUrl(url, newTab) {
  if (newTab) window.open(url, '_blank'); else location.href = url;
}

q.addEventListener('input', renderResults);
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
  else if (e.key === 'Escape') { q.value = ''; renderResults(); q.blur(); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    const newTab = e.ctrlKey || e.metaKey;
    const r = results[active];
    if (!q.value.trim()) return;
    if (r && r.kind === 'cmd') { runPalette(r.cmd); return; }
    if (q.value.trim().startsWith('>')) return; // eşleşen komut yoksa web'de arama
    if (!r || r.kind === 'web') webSearch(q.value.trim(), newTab);
    else if (r.kind === 'tab' && !newTab) switchToTab(r);
    else { trackClick(r.url); openUrl(r.url, newTab); }
  }
});
q.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== q) resultsEl.hidden = true; }, 150));
q.addEventListener('focus', async () => { await refreshTabs(); if (q.value.trim()) renderResults(); });

document.addEventListener('keydown', (e) => {
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (document.querySelector('dialog[open]')) return; // açık pencere varken kısayollar çalışmasın
  if (e.key === '/') { e.preventDefault(); q.focus(); return; }
  // Filtre sonuçlarındayken Esc filtre kutusuna döner (gizli klasör görünümünde geri gitmesin).
  if (e.key === 'Escape' && !$('sideSearch').hidden && $('side').contains(document.activeElement)) { e.preventDefault(); bmFilter.focus(); return; }
  // Kenar çubuğunda bir üst klasöre dön.
  if ((e.key === 'Backspace' || e.key === 'Escape' || (e.altKey && e.key === 'ArrowLeft')) && navStack.length && !$('paneBm').hidden) { e.preventDefault(); goBack(); return; }
  // Kenar çubuğunda ok tuşlarıyla öğeler arasında gezin.
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && $('side').contains(document.activeElement)) {
    const items = [...$('side').querySelectorAll('button, a, #bmFilter')].filter((x) => x.offsetParent !== null);
    const i = items.indexOf(document.activeElement);
    const next = items[i + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) { e.preventDefault(); next.focus(); }
    return;
  }
  // Sayfada herhangi bir harfe basınca doğrudan aramaya yaz; filtre sonuçlarındayken filtreye.
  if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && /\S/.test(e.key)) {
    (!$('sideSearch').hidden && $('side').contains(document.activeElement) ? bmFilter : q).focus();
  }
});

/* =========================================================
   Hava durumu (Open-Meteo — anahtar gerektirmez)
   ========================================================= */
const WMO = {
  0: ['☀️', '🌙'], 1: ['🌤️', '🌙'], 2: ['⛅', '☁️'], 3: ['☁️', '☁️'],
  45: ['🌫️'], 48: ['🌫️'],
  51: ['🌦️'], 53: ['🌦️'], 55: ['🌧️'], 56: ['🌧️'], 57: ['🌧️'],
  61: ['🌦️'], 63: ['🌧️'], 65: ['🌧️'], 66: ['🌧️'], 67: ['🌧️'],
  71: ['🌨️'], 73: ['🌨️'], 75: ['❄️'], 77: ['🌨️'],
  80: ['🌦️'], 81: ['🌧️'], 82: ['⛈️'], 85: ['🌨️'], 86: ['❄️'],
  95: ['⛈️'], 96: ['⛈️'], 99: ['⛈️'],
};
function wmo(code, isDay = 1) {
  const w = WMO[code] || ['🌡️'];
  return { text: WMO[code] ? t('wmo.' + code) : '—', icon: (!isDay && w[1]) ? w[1] : w[0] };
}
const DEFAULT_LOC = { mode: 'auto' }; // konum: tarayıcı konumu ya da kullanıcının seçtiği şehir; ikisi de yoksa şehir seçmesi istenir
const CACHE_MIN = 20;
const AUTO_LOC_KEY = LANG === 'tr' ? 'autoLocTr' : 'autoLocEn'; // otomatik konum adı dile göre önbelleğe alınır
// Birimler ayarlardan (settings.region; settings.js). Ayarlar henüz yüklenmediyse °C ve km/h.
const WIND_LABEL = { kmh: 'km/h', mph: 'mph', ms: 'm/s' };
const wxUnits = () => {
  const r = (typeof settings !== 'undefined' && settings.region) || {};
  return { temp: r.temp === 'F' ? 'F' : 'C', wind: WIND_LABEL[r.wind] ? r.wind : 'kmh' };
};

function getPosition() {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => res(null), { timeout: 8000, maximumAge: 3600e3 });
  });
}
async function reverseName(lat, lon) {
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=${LANG}`);
    const j = await r.json();
    return j.city || j.locality || j.principalSubdivision || null;
  } catch { return null; }
}

async function resolveLocation() {
  const saved = await store.get('loc', DEFAULT_LOC);
  if (saved.mode === 'city') return saved;
  const cachedAuto = await store.get(AUTO_LOC_KEY, null);
  if (cachedAuto && Date.now() - cachedAuto.at < 6 * 3600e3) return cachedAuto;
  const pos = await getPosition();
  if (!pos) return null; // konum izni yoksa kullanıcıdan şehir seçmesi istenir
  const loc = { mode: 'auto', ...pos, name: (await reverseName(pos.lat, pos.lon)) || t('wx.yourLocation'), at: Date.now() };
  store.set(AUTO_LOC_KEY, loc);
  return loc;
}

async function loadWeather(force = false) {
  try {
    const loc = await resolveLocation();
    $('weather').classList.toggle('no-loc', !loc);
    if (!loc) {
      $('wCityName').textContent = t('wx.setCity');
      $('wDesc').textContent = t('wx.allowLoc');
      return;
    }
    $('wCityName').textContent = loc.name;
    const u = wxUnits();
    const key = `${loc.lat.toFixed(2)},${loc.lon.toFixed(2)},${u.temp},${u.wind}`;
    let cache = await store.get('wx', null);
    const stale = !cache || !cache.data || !cache.data.daily || !cache.data.daily.weather_code; // eski önbellekte 5 günlük veri yok
    if (force || stale || cache.key !== key || Date.now() - cache.at > CACHE_MIN * 60e3) {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + loc.lat + '&longitude=' + loc.lon +
        '&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,relative_humidity_2m' +
        '&hourly=temperature_2m,weather_code,precipitation_probability,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=6' +
        (u.temp === 'F' ? '&temperature_unit=fahrenheit' : '') + (u.wind === 'mph' ? '&wind_speed_unit=mph' : u.wind === 'ms' ? '&wind_speed_unit=ms' : '');
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      cache = { key, at: Date.now(), data: await r.json() };
      store.set('wx', cache);
    }
    renderWeather(cache.data);
  } catch (err) {
    $('wDesc').textContent = t('wx.unavailable');
    console.warn('[yeni-sekme] hava durumu', err);
  }
}

function renderWeather(d) {
  const c = d.current;
  const w = wmo(c.weather_code, c.is_day);
  $('wIcon').textContent = w.icon;
  $('wTemp').textContent = Math.round(c.temperature_2m) + '°';
  $('wDesc').textContent = t('wx.desc', { text: w.text, feels: Math.round(c.apparent_temperature), hum: c.relative_humidity_2m, wind: Math.round(c.wind_speed_10m), unit: WIND_LABEL[wxUnits().wind] });
  $('wRange').textContent = t('wx.range', { lo: Math.round(d.daily.temperature_2m_min[0]), hi: Math.round(d.daily.temperature_2m_max[0]) });

  // Sonraki 5 saat (API saatleri konumun yerel saatinde, "YYYY-MM-DDTHH:00" biçiminde).
  // 5 günlük görünümle aynı satır biçimi ve sayısı: sekme değişince kart boyu değişmesin.
  const nowKey = c.time.slice(0, 13);
  let start = d.hourly.time.findIndex((t) => t.slice(0, 13) === nowKey);
  if (start < 0) start = 0;
  const cells = [];
  for (let i = start + 1; i < Math.min(start + 6, d.hourly.time.length); i++) {
    const hw = wmo(d.hourly.weather_code[i], d.hourly.is_day[i]);
    const pp = d.hourly.precipitation_probability[i];
    cells.push(el('div', { class: 'w-day', title: hw.text },
      el('span', { class: 'w-day-name', text: d.hourly.time[i].slice(11, 16) }),
      el('span', { class: 'w-day-ic', text: hw.icon }),
      el('span', { class: 'w-day-pp', text: pp ? '💧' + pp + '%' : '' }),
      el('span', { class: 'w-day-t' }, el('b', { text: Math.round(d.hourly.temperature_2m[i]) + '°' }))));
  }
  $('wHours').replaceChildren(...cells);

  // Sonraki 5 gün (yarından itibaren). Gün adı, tarih dizesinden UTC öğlen saatiyle hesaplanır (saat dilimi kayması olmasın).
  const dayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
  const days = [];
  for (let i = 1; i < Math.min(6, d.daily.time.length); i++) {
    const dw = wmo(d.daily.weather_code[i]);
    const pp = d.daily.precipitation_probability_max ? d.daily.precipitation_probability_max[i] : null;
    days.push(el('div', { class: 'w-day', title: dw.text },
      el('span', { class: 'w-day-name', text: dayFmt.format(new Date(d.daily.time[i] + 'T12:00:00Z')) }),
      el('span', { class: 'w-day-ic', text: dw.icon }),
      el('span', { class: 'w-day-pp', text: pp ? '💧' + pp + '%' : '' }),
      el('span', { class: 'w-day-t' }, el('b', { text: Math.round(d.daily.temperature_2m_max[i]) + '°' }), ' ' + Math.round(d.daily.temperature_2m_min[i]) + '°')));
  }
  $('wDays').replaceChildren(...days);
}

// Hava durumu kartında "Hourly" ve "5 days" sekmeleri; seçim hatırlanır.
function setWxTab(days) {
  $('wHours').hidden = days;
  $('wDays').hidden = !days;
  $('wTabHours').setAttribute('aria-selected', String(!days));
  $('wTabDays').setAttribute('aria-selected', String(days));
}
$('wTabHours').addEventListener('click', () => { setWxTab(false); store.set('wxDaysOpen', false); });
$('wTabDays').addEventListener('click', () => { setWxTab(true); store.set('wxDaysOpen', true); });
store.get('wxDaysOpen', false).then(setWxTab);

// Şehir değiştirme
$('wCity').addEventListener('click', () => {
  const f = $('wCityForm'); f.hidden = !f.hidden;
  if (!f.hidden) { $('wCityInput').value = ''; $('wCityInput').focus(); }
});
$('wCityForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('wCityInput').value.trim();
  if (!name) return;
  try {
    const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=' + LANG + '&name=' + encodeURIComponent(name));
    const j = await r.json();
    const g = j.results && j.results[0];
    if (!g) { $('wCityInput').value = ''; $('wCityInput').placeholder = t('wx.notFound'); return; }
    await store.set('loc', { mode: 'city', name: g.name, lat: g.latitude, lon: g.longitude });
    $('wCityForm').hidden = true;
    loadWeather(true);
  } catch { $('wCityInput').placeholder = t('common.connError'); }
});
$('wAuto').addEventListener('click', async () => {
  await store.set('loc', DEFAULT_LOC);
  await store.set('autoLocEn', null);
  await store.set('autoLocTr', null);
  $('wCityForm').hidden = true;
  loadWeather(true);
});

/* =========================================================
   Başlatma
   ========================================================= */
(async function init() {
  clicks = await store.get('clicks', {});
  await loadBookmarks();
  loadWeather();
  setInterval(() => loadWeather(), CACHE_MIN * 60e3);

  // Chrome'da yer imi eklenir/silinir/taşınırsa sayfayı yenilemeden güncelle.
  if (isExt && ext.bookmarks) {
    let t;
    const refresh = () => { clearTimeout(t); t = setTimeout(loadBookmarks, 200); };
    for (const ev of ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportEnded']) {
      ext.bookmarks[ev] && ext.bookmarks[ev].addListener(refresh);
    }
  }
})();
