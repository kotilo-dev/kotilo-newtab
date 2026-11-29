'use strict';
/* GitHub kartı: kullanıcının kendi kişisel erişim anahtarıyla (token)
   - inceleme bekleyen PR'lar (review-requested), - açık PR'ları (author), - okunmamış bildirim sayısı.
   Anahtar yalnızca bu cihazda: storage.local "ghToken" (yedeğe girmez). api.github.com için izin, bağlanırken bir kez istenir
   (optional_host_permissions). Sonuçlar 5 dakika storage.local "ghCache"te tutulur; kart kapalıyken istek yapılmaz.
   Bildirim sayısı klasik anahtarda "notifications" yetkisi ister; ince ayarlı anahtarlarda desteklenmez, o zaman gizlenir.
   newtab.js ve manage.js'ten sonra yüklenir. */
const GH_API = 'https://api.github.com', GH_TTL = 5 * 60e3;
let ghToken = '', ghCache = null, ghBusy = false;

async function gh(path) {
  const r = await fetch(GH_API + path, { headers: { Authorization: 'Bearer ' + ghToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, credentials: 'omit', cache: 'no-store' });
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
const ghItem = (i) => ({ title: i.title, url: i.html_url, repo: (i.repository_url || '').split('/').slice(-2).join('/'), num: i.number, at: i.updated_at, draft: !!i.draft });

async function loadGithub(force) {
  if (!ghToken || ghBusy || $('wGithub').hidden) return;
  if (!force && ghCache && Date.now() - ghCache.at < GH_TTL) return;
  ghBusy = true;
  $('ghState').textContent = t('gh.loading');
  try {
    const me = (ghCache && ghCache.login) || (await gh('/user')).login;
    const q = (s) => gh('/search/issues?per_page=20&sort=updated&q=' + encodeURIComponent(s + ' is:pr is:open archived:false'));
    const [rev, mine, notes] = await Promise.all([
      q('review-requested:' + me), q('author:' + me),
      gh('/notifications?per_page=50').then((n) => n.length, () => null), // yetki yoksa sayıyı gösterme
    ]);
    ghCache = { at: Date.now(), login: me, review: rev.items.map(ghItem), mine: mine.items.map(ghItem), unread: notes };
    await store.set('ghCache', ghCache);
    $('ghState').textContent = '';
  } catch (err) {
    console.warn('[new-tab] github', err);
    $('ghState').textContent = err.status === 401 ? t('gh.badToken') : err.status === 403 ? t('gh.limited') : t('gh.fail');
  } finally { ghBusy = false; }
  renderGithub();
}

function ghRow(i) {
  return el('a', { class: 'gh-row', href: i.url, title: i.title },
    el('span', { class: 'gh-title', text: (i.draft ? '◌ ' : '') + i.title }),
    el('small', { class: 'muted', text: i.repo + ' #' + i.num + ' · ' + relTime(Date.parse(i.at)) }));
}
function renderGithub() {
  const on = !!ghToken;
  $('ghForm').hidden = on && !$('ghForm').dataset.open;
  $('ghMenu').hidden = !on;
  const c = on ? ghCache : null;
  const bell = $('ghBell');
  bell.hidden = !(c && c.unread);
  if (c && c.unread) { bell.textContent = '🔔 ' + (c.unread >= 50 ? '50+' : c.unread); bell.title = tn('gh.unread', c.unread); }
  if (!on) { $('ghList').replaceChildren(el('div', { class: 'card-empty', text: t('gh.intro') })); return; }
  if (!c) { $('ghList').replaceChildren(); return; }
  const sec = (title, items, empty) => [el('div', { class: 'gh-sec', text: title + ' · ' + items.length }), ...(items.length ? items.map(ghRow) : [el('div', { class: 'card-empty small', text: empty })])];
  $('ghList').replaceChildren(...sec(t('gh.review'), c.review, t('gh.noReview')), ...sec(t('gh.mine'), c.mine, t('gh.noMine')));
}

$('ghForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const tok = $('ghToken').value.trim();
  if (!/^[A-Za-z0-9_]{20,255}$/.test(tok)) { $('ghState').textContent = t('gh.badToken'); return; }
  const save = async (ok) => {
    if (!ok) { $('ghState').textContent = t('gh.denied'); return; }
    ghToken = tok; ghCache = null;
    await store.set('ghToken', ghToken); await store.set('ghCache', null);
    $('ghToken').value = ''; delete $('ghForm').dataset.open;
    renderGithub();
    loadGithub(true);
  };
  // İzin isteği kullanıcı hareketinin içinde, beklemeden yapılmalı (Firefox başka türlü reddeder).
  if (isExt && ext.permissions) ext.permissions.request({ origins: [GH_API + '/*'] }).then(save, () => save(false));
  else save(true);
});
$('ghMenu').addEventListener('click', (e) => {
  e.stopPropagation();
  const r = e.currentTarget.getBoundingClientRect();
  openMenu(r.left, r.bottom + 4, [
    { label: t('gh.refresh'), run: () => loadGithub(true) },
    { label: t('gh.change'), run: () => { $('ghForm').dataset.open = '1'; renderGithub(); $('ghToken').focus(); } },
    '-',
    { label: t('gh.disconnect'), danger: true, run: async () => {
      ghToken = ''; ghCache = null;
      await store.set('ghToken', ''); await store.set('ghCache', null);
      $('ghState').textContent = '';
      renderGithub();
    } },
  ]);
});

(async function initGithub() {
  const [tok, cache] = await Promise.all([store.get('ghToken', ''), store.get('ghCache', null)]);
  ghToken = typeof tok === 'string' ? tok : '';
  ghCache = cache && Array.isArray(cache.review) ? cache : null;
  renderGithub();
  const card = $('wGithub');
  card.addEventListener('cardshow', () => loadGithub());
  loadGithub();
  setInterval(() => loadGithub(), GH_TTL);
})();
