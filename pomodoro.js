'use strict';
/* Pomodoro kartı. Durum chrome.storage.local → "pomo": { mode, running, endsAt, remaining, round, durations }.
   - Bütün açık yeni sekmeler aynı durumu okur (storage.onChanged); bitişi arka plan (background.js) bir alarmla yakalar,
     bildirimi gösterir ve sonraki aşamaya geçirir. Arka plan yoksa (önizleme) sayfa kendisi geçirir.
   - 4 odak turundan sonra uzun mola. Süre bitince görünür sekmede kısa bir ses çalar; çalışırken sekme başlığında kalan süre yazar.
   newtab.js'ten sonra yüklenir ($, el, ext, isExt, store). */

const POMO_DEFAULT_MIN = { focus: 25, short: 5, long: 15 };
const POMO_LABEL = { focus: t('pomo.mode.focus'), short: t('pomo.mode.short'), long: t('pomo.mode.long') };
let pomo = null;
const baseTitle = document.title;

const pomoDur = (m) => ((pomo && pomo.durations && pomo.durations[m]) || POMO_DEFAULT_MIN[m]) * 60e3;
const remainingMs = () => (pomo.running ? Math.max(0, pomo.endsAt - Date.now()) : pomo.remaining);
const fmtClock = (ms) => { const s = Math.ceil(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

async function savePomo(next) {
  pomo = next;
  await store.set('pomo', pomo);
  renderPomo();
}
function setAlarm() {
  if (!isExt || !ext.alarms) return;
  if (pomo.running) ext.alarms.create('pomodoro', { when: pomo.endsAt });
  else ext.alarms.clear('pomodoro');
}
function pomoLog(st) { // background.js'teki logFocus ile aynı kural
  if (st.mode !== 'focus') return st.log;
  const key = ymd(new Date()), log = { ...(st.log || {}) };
  const [m, n] = log[key] || [0, 0];
  log[key] = [m + pomoDur('focus') / 60e3, n + 1];
  const keys = Object.keys(log).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete log[k];
  return log;
}
function pomoNext(st, skipped) { // background.js'teki nextState ile aynı kural; atlanan oturum günlüğe yazılmaz
  const round = st.mode === 'focus' ? (st.round || 0) + 1 : (st.round || 0);
  const mode = st.mode === 'focus' ? (round % 4 === 0 ? 'long' : 'short') : 'focus';
  return { ...st, mode, round, running: false, endsAt: null, remaining: pomoDur(mode), finishedAt: Date.now(), finishedMode: st.mode, log: skipped ? st.log : pomoLog(st) };
}

async function pomoStartPause() {
  if (pomo.running) await savePomo({ ...pomo, running: false, remaining: remainingMs(), endsAt: null });
  else await savePomo({ ...pomo, running: true, endsAt: Date.now() + pomo.remaining });
  setAlarm();
}
async function pomoReset() { await savePomo({ ...pomo, running: false, endsAt: null, remaining: pomoDur(pomo.mode) }); setAlarm(); }
async function pomoSkip() { await savePomo({ ...pomoNext(pomo, true), finishedAt: null }); setAlarm(); }
async function pomoSetMode(mode) { await savePomo({ ...pomo, mode, running: false, endsAt: null, remaining: pomoDur(mode) }); setAlarm(); }

// Kısa, yumuşak bir zil sesi (dosya gerektirmez).
function chime() {
  try {
    const ac = new AudioContext();
    [0, 0.25, 0.5].forEach((t, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = [880, 660, 990][i];
      g.gain.setValueAtTime(0.0001, ac.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t + 0.4);
      o.connect(g).connect(ac.destination); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.45);
    });
    setTimeout(() => ac.close(), 1500);
  } catch { /* ses çalınamazsa sessiz geç */ }
}

/* ---- Pomodoro kartının İstatistik sekmesi: pomo.log'dan bugün, son 7 gün ve gün serisi ---- */
const psDayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'short' });
let psKey = '';
function renderPomoStats() {
  const log = (pomo && pomo.log) || {};
  const key = JSON.stringify(log) + ymd(new Date());
  if (key === psKey) return; // her saniye çağrılır; yalnızca değişince çiz
  psKey = key;
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
  const vals = days.map((d) => (log[ymd(d)] || [0, 0]));
  const max = Math.max(25, ...vals.map((v) => v[0]));
  const [tm, tc] = vals[6];
  $('psToday').textContent = fmtMin(tm);
  $('psTodayLbl').textContent = t('ps.today') + ' · ' + tn('ps.sessions', tc);
  $('psChart').replaceChildren(...days.map((d, i) => el('div', { class: 'ps-col' + (i === 6 ? ' today' : ''), title: psDayFmt.format(d) + ': ' + fmtMin(vals[i][0]) },
    el('div', { class: 'ps-bar-wrap' }, el('div', { class: 'ps-bar', style: `height:${Math.round(100 * vals[i][0] / max)}%` })),
    el('small', { text: psDayFmt.format(d) }))));
  $('psChart').setAttribute('aria-label', days.map((d, i) => psDayFmt.format(d) + ' ' + fmtMin(vals[i][0])).join(', '));
  const week = vals.reduce((s, v) => s + v[0], 0);
  $('psWeek').textContent = t('ps.week', { time: fmtMin(week), n: vals.reduce((s, v) => s + v[1], 0) });
  // Seri: bugün odak yoksa dünden geriye, en az bir oturum olan kesintisiz gün sayısı.
  let k = 0;
  const d = new Date();
  if (!log[ymd(d)]) d.setDate(d.getDate() - 1);
  while (log[ymd(d)]) { k++; d.setDate(d.getDate() - 1); }
  $('psStreak').textContent = k ? '🔥 ' + tn('ps.streak', k) : '';
}
const fmtMin = (m) => (m >= 60 ? t('ps.hm', { h: Math.floor(m / 60), m: Math.round(m % 60) }) : t('ps.m', { m: Math.round(m) }));

function renderPomo() {
  renderPomoStats();
  if (!pomo) return;
  const ms = remainingMs();
  $('pomoTime').textContent = fmtClock(ms);
  $('pomoStart').textContent = pomo.running ? t('pomo.pause') : (pomo.remaining < pomoDur(pomo.mode) ? t('pomo.resume') : t('pomo.start'));
  $('wPomo').classList.toggle('running', !!pomo.running);
  $('wPomo').dataset.mode = pomo.mode;
  document.querySelectorAll('#pomoModes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === pomo.mode)));
  // Tur noktaları: mevcut 4'lü döngüde tamamlanan odaklar
  const done = (pomo.round || 0) % 4;
  $('pomoDots').replaceChildren(...[0, 1, 2, 3].map((i) => el('span', { class: 'pomo-dot' + (i < done ? ' on' : '') })));
  $('pomoDots').title = t('pomo.completed', { n: pomo.round || 0 });
  const total = pomoDur(pomo.mode);
  $('pomoBar').style.width = (100 * (1 - ms / total)).toFixed(2) + '%';
  $('pomoMsg').textContent = pomo.finishedAt && Date.now() - pomo.finishedAt < 10 * 60e3 && !pomo.running
    ? t('pomo.finished', { done: POMO_LABEL[pomo.finishedMode], next: POMO_LABEL[pomo.mode].toLocaleLowerCase(LOCALE) }) : POMO_LABEL[pomo.mode];
  document.title = pomo.running ? `${fmtClock(ms)} · ${POMO_LABEL[pomo.mode]}` : baseTitle;
}

// Her saniye: geri sayım; süre bittiyse arka planın geçirmesini kısa bir süre bekle, olmazsa (önizleme) kendin geçir.
setInterval(() => {
  if (!pomo) return;
  if (pomo.running && Date.now() >= pomo.endsAt + (isExt && ext.alarms ? 4000 : 0)) {
    // Başka bir sekme ya da arka plan bu arada geçirdiyse tekrar geçirme (çift tur sayılmasın).
    store.get('pomo', null).then((cur) => {
      if (!cur || !cur.running || cur.endsAt !== pomo.endsAt) { if (cur) { pomo = cur; renderPomo(); } return; }
      chime();
      savePomo(pomoNext(cur));
    });
    return;
  }
  renderPomo();
}, 1000);

// Sayaç / İstatistik sekmesi; son seçilen bu cihazda hatırlanır.
function setPomoTab(stats) {
  $('pomoTimer').hidden = stats;
  $('pomoStats').hidden = !stats;
  $('pomoTabTimer').setAttribute('aria-selected', String(!stats));
  $('pomoTabStats').setAttribute('aria-selected', String(stats));
  if (stats) { psKey = ''; renderPomoStats(); }
}
$('pomoTabTimer').addEventListener('click', () => { setPomoTab(false); store.set('pomoTab', 'timer'); });
$('pomoTabStats').addEventListener('click', () => { setPomoTab(true); store.set('pomoTab', 'stats'); });
store.get('pomoTab', 'timer').then((v) => setPomoTab(v === 'stats'));

$('pomoStart').addEventListener('click', pomoStartPause);
$('pomoReset').addEventListener('click', pomoReset);
$('pomoSkip').addEventListener('click', pomoSkip);
document.querySelectorAll('#pomoModes button').forEach((b) => b.addEventListener('click', () => pomoSetMode(b.dataset.mode)));

(async function initPomo() {
  const saved = await store.get('pomo', null);
  pomo = saved || { mode: 'focus', running: false, endsAt: null, remaining: POMO_DEFAULT_MIN.focus * 60e3, round: 0 };
  renderPomo();
  if (isExt) ext.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch.pomo) return;
    const prev = pomo; pomo = ch.pomo.newValue;
    // Arka plan aşamayı geçirdiyse (çalışıyordu → bitti) görünür sekmede zil çal.
    if (prev && prev.running && pomo && !pomo.running && pomo.finishedAt && document.visibilityState === 'visible') chime();
    renderPomo();
  });
})();
