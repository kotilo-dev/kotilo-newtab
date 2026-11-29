'use strict';
/* Komut paleti: arama çubuğuna ">" ile başlayan yazı komut listesini açar (newtab.js renderResults → paletteMatch).
   Örnekler: ">anime" (düzene geç), ">todo süt al", ">not toplantı 14:00", ">oku example.com", ">pomodoro", ">ayarlar".
   Bağımsız değişkenli komutlar (todo, not, oku) anahtar kelimeden sonraki metni alır; metin yoksa seçince kutuya
   "> todo " yazılır ve kullanıcı devam eder. Anahtar kelimeler iki dilde de çalışır.
   En son yüklenir: bütün kart dosyalarının fonksiyonlarını kullanır. */
const P_ICON = '›';

function paletteCommands() {
  const cmds = [];
  const add = (label, keys, run, opt = {}) => cmds.push({ label, keys: keys.map(norm), run, ...opt });
  // Düzenler
  for (const l of [null, ...layouts.list]) {
    const name = l ? l.name : t('lay.default');
    if ((l ? l.id : null) !== layouts.active) add(t('pal.layout', { name }), ['layout', 'düzen', 'workspace', name], () => switchLayout(l ? l.id : null));
  }
  if (layouts.draft) add(t('pal.saveLayout'), ['save', 'kaydet'], saveLayout);
  add(t('lay.saveAs'), ['save as', 'farklı kaydet', 'new layout', 'yeni düzen'], saveLayoutAs);
  // Kartlara ekleme
  add(t('pal.todo'), ['todo', 'yapılacak', 'görev', 'task'], (a) => { todos.push({ id: Date.now(), text: a.slice(0, 200), done: false }); saveTodos(); return t('pal.added'); }, { arg: true });
  add(t('pal.note'), ['note', 'not'], (a) => {
    const n = $('note');
    n.value = (n.value.replace(/\s+$/, '') + (n.value.trim() ? '\n' : '') + a).slice(0, 100000);
    n.dispatchEvent(new Event('input')); // not kartı kendi kaydeder
    return t('pal.added');
  }, { arg: true });
  add(t('pal.read'), ['read', 'oku', 'sonra oku', 'later'], async (a) => ((await addReading(a)) ? t('pal.added') : t('dlg.invalidUrl')), { arg: true });
  add(t('pal.event'), ['event', 'etkinlik', 'ajanda', 'agenda'], (a) => editEvent(null, a), { dialog: true });
  add(t('pal.countdown'), ['countdown', 'geri sayım'], (a) => editCountdown(null, a), { dialog: true });
  add(t('pal.quick'), ['quick', 'hızlı erişim', 'site'], () => editQuick(null));
  for (const h of habits) {
    const done = h.d.includes(dayNum());
    add(t(done ? 'pal.habitUndo' : 'pal.habit', { name: h.name }), ['habit', 'alışkanlık', h.name], () => toggleDay(h, dayNum()));
  }
  // Pomodoro
  if (pomo) {
    add(pomo.running ? t('pal.pomoPause') : t('pal.pomoStart'), ['pomodoro', 'pomo', 'focus', 'odak', 'timer'], pomoStartPause);
    add(t('pal.pomoReset'), ['pomodoro reset', 'pomo sıfırla'], pomoReset);
  }
  // Görünüm ve paneller
  add(t('pal.settings'), ['settings', 'ayarlar', 'preferences'], () => { toggleSettings(true); setSetTab('look'); });
  add(t('pal.backup'), ['backup', 'yedek', 'export'], () => { toggleSettings(true); setSetTab('data'); });
  add(settings.sidebar ? t('pal.sideHide') : t('pal.sideShow'), ['sidebar', 'kenar çubuğu', 'bookmarks', 'yer imleri'], () => { settings.sidebar = !settings.sidebar; saveSettings(); });
  for (const id of CARD_IDS) {
    const on = cardOn(id);
    add(t(on ? 'pal.cardHide' : 'pal.cardShow', { name: CARD_LABELS[id] }), ['card', 'kart', CARD_LABELS[id]], () => {
      if (id === 'weather') settings.weather = !on; else settings.cards[id] = !on;
      saveSettings();
    });
  }
  return cmds;
}

// Yazılana uyan komutlar: bağımsız değişkenli komutta anahtar kelimeyle başlıyorsa önce o; değilse bütün kelimeler etikette ya da anahtarlarda geçmeli.
function paletteMatch(text) {
  const raw = text.trim(), qn = norm(raw), terms = qn.split(/\s+/).filter(Boolean);
  const out = [];
  for (const c of paletteCommands()) {
    if (c.arg || c.dialog) {
      const k = c.keys.find((k) => qn === k || qn.startsWith(k + ' '));
      if (k) { out.push({ ...c, argVal: raw.slice(k.length).trim(), score: 3 }); continue; }
    }
    const hay = norm(c.label) + ' ' + c.keys.join(' ');
    if (terms.every((x) => hay.includes(x))) out.push({ ...c, argVal: '', score: terms.length ? 2 : 1 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 12);
}
// Seçilen komutu çalıştırır. Bağımsız değişken gereken komut boş seçildiyse kutuya anahtar kelimeyi yazar ve beklemeye geçer.
async function runPalette(c) {
  if (c.arg && !c.argVal) { q.value = '> ' + c.keys[0] + ' '; q.focus(); renderResults(); return; }
  q.value = '';
  resultsEl.hidden = true;
  if (!c.dialog) q.blur();
  const msg = await c.run(c.argVal);
  if (typeof msg === 'string') paletteToast(msg);
}
let toastTimer = 0;
function paletteToast(text) {
  let n = $('palToast');
  if (!n) { n = el('div', { id: 'palToast', class: 'pal-toast glass', role: 'status' }); document.body.append(n); }
  n.textContent = text;
  n.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => n.classList.remove('on'), 1800);
}
function paletteRow(c, i) {
  const label = c.argVal ? c.label + ': “' + c.argVal + '”' : c.label + (c.arg ? '…' : '');
  const a = el('a', { href: '#' }, el('span', { class: 'fav pal-ic', text: P_ICON }),
    el('div', { class: 'r-text' }, el('div', { class: 'r-title', text: label })));
  a.addEventListener('click', (e) => { e.preventDefault(); runPalette(c); });
  const li = el('li', { role: 'option', class: 'r-cmd' + (i === active ? ' active' : '') }, a);
  li.addEventListener('mousemove', () => setActive(i));
  return li;
}
function renderPalette(text) {
  results = paletteMatch(text).map((c) => ({ kind: 'cmd', cmd: c }));
  active = 0;
  resultsEl.replaceChildren(el('li', { class: 'r-head', text: t('pal.head') }),
    ...(results.length ? results.map((r, i) => paletteRow(r.cmd, i)) : [el('li', { class: 'r-head', text: t('pal.none') })]));
  resultsEl.hidden = false;
}
