'use strict';
/* Liquid cam: camın kenarında mercek gibi kırılma.
   Her cam öğesi için boyutuna uygun bir yer değiştirme haritası (SVG feDisplacementMap) üretilir ve öğeye
   --lg-url değişkeniyle verilir; CSS bunu backdrop-filter zincirinin sonuna ekler. Aynı boyuttaki öğeler
   aynı filtreyi paylaşır. Firefox backdrop-filter içinde url() desteklemediği için orada hiçbir şey yapılmaz;
   ışık halkası ve ton CSS'te olduğu için yine görünür. */
(() => {
  if (/Firefox\//.test(navigator.userAgent)) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  const defs = document.createElementNS(NS, 'defs');
  svg.append(defs);
  const filters = new Map(); // "g;w;h;r" → filtre kimliği

  // Kenara yakın pikseller camın içine doğru kaydırılır; etki kenara yaklaştıkça sertleşir (kalın mercek kenarı).
  // R kanalı yatay, G kanalı dikey kaydırma: 128 = kaydırma yok.
  function dispMap(w, h, r, bezel) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h), d = img.data;
    const hw = w / 2, hh = h / 2, cx = hw - r, cy = hh - r;
    for (let j = 0; j < h; j++) {
      const py = j + 0.5 - hh, ay = Math.abs(py), sy = py < 0 ? -1 : 1;
      for (let i = 0; i < w; i++) {
        const px = i + 0.5 - hw, ax = Math.abs(px);
        const qx = ax - cx, qy = ay - cy;
        let dist, nx, ny;
        if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; dist = r - l; nx = qx / l; ny = qy / l; }
        else if (qx > qy) { dist = hw - ax; nx = 1; ny = 0; }
        else { dist = hh - ay; nx = 0; ny = 1; }
        const t = Math.max(0, 1 - dist / bezel), m = t * t;
        const k = (j * w + i) * 4;
        d[k] = 128 - (px < 0 ? -1 : 1) * nx * m * 127;
        d[k + 1] = 128 - sy * ny * m * 127;
        d[k + 2] = 128; d[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  function filterFor(w, h, r) {
    // Kenar kalınlığı ve kırılma gücü öğenin küçük kenarıyla orantılı: düğmede ince, kartta kalın.
    const bezel = Math.max(6, Math.min(30, Math.min(w, h) / 4));
    const scale = Math.round(bezel * 1.6);
    const key = `${w};${h};${r}`;
    let id = filters.get(key);
    if (id) return id;
    if (filters.size > 40) { filters.clear(); defs.replaceChildren(); } // pencere çok kez boyutlandıysa eskileri at
    id = 'lg' + Math.random().toString(36).slice(2, 8);
    const f = document.createElementNS(NS, 'filter');
    for (const [a, v] of Object.entries({ id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(a, v);
    const im = document.createElementNS(NS, 'feImage');
    for (const [a, v] of Object.entries({ href: dispMap(w, h, Math.min(r, w / 2, h / 2), bezel), x: 0, y: 0, width: w, height: h, result: 'map', preserveAspectRatio: 'none' })) im.setAttribute(a, v);
    const dm = document.createElementNS(NS, 'feDisplacementMap');
    for (const [a, v] of Object.entries({ in: 'SourceGraphic', in2: 'map', scale, xChannelSelector: 'R', yChannelSelector: 'G' })) dm.setAttribute(a, v);
    f.append(im, dm);
    defs.append(f);
    filters.set(key, id);
    return id;
  }

  function apply(el) {
    const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
    if (w < 8 || h < 8) { el.style.removeProperty('--lg-url'); return; } // gizli öğe
    const rad = getComputedStyle(el).borderTopLeftRadius; // "16px" ya da yuvarlak düğmede "50%"
    const r = Math.round((parseFloat(rad) || 0) * (rad.endsWith('%') ? Math.min(w, h) / 100 : 1));
    el.style.setProperty('--lg-url', `url(#${filterFor(w, h, r)})`);
  }

  const ro = new ResizeObserver((entries) => { for (const e of entries) apply(e.target); });
  const watched = new WeakSet();
  function scan() {
    document.querySelectorAll('.glass, .side').forEach((el) => {
      if (watched.has(el)) return;
      watched.add(el);
      ro.observe(el);
    });
  }
  function start() {
    document.body.append(svg);
    scan();
    // Kartlar sonradan eklenebilir ya da gösterilebilir (düzenler, gizli kartlar); yeni cam öğelerini izle.
    // Saat gibi sık değişen metinler de olay üretir; taramayı kare başına bire indir.
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; scan(); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
