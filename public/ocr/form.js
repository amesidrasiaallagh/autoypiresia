/* Δομή του εντύπου «Υπηρεσία – κατάσταση προσωπικού» (στήλες-πίνακες με τίτλους κατηγοριών).
   Χρησιμοποιεί τη μηχανή ανάγνωσης (engine.js). Τρέχει σε Node και στον browser. */
(function (root) {
  'use strict';
  const E = root.OCR || (typeof require === 'function' ? require('./engine.js') : null);
  const F = {};

  // Διάταξη: στήλες από τα πλαίσια των πινάκων. Όταν δύο πίνακες ακουμπούν και ενωθούν σε ένα πλαίσιο,
  // χωρίζονται στην κάθετη γραμμή που τους χωρίζει.
  F.layout = function (im, an) {
    const lay = E.layout(im, an), { w, g } = im;
    const W = w * 0.19;                      // πλάτος ενός πίνακα (περίπου) σε σελίδα Α4 οριζόντια
    const out = [];
    for (const c of lay.cols) {
      const cw = c.x1 - c.x0, n = Math.round(cw / W);
      if (n < 2) { out.push(c); continue; }
      const cuts = [c.x0];
      for (let k = 1; k < n; k++) {
        const xm = Math.round(c.x0 + cw * k / n);
        let bx = xm, bv = -1;
        for (let x = xm - 70; x <= xm + 70; x++) {
          let v = 0;
          for (let y = c.y0 + 20; y < c.boxes[0].y1 - 20; y += 2) { const i = y * w + x; if (Math.min(g[i - 2], g[i - 1], g[i], g[i + 1], g[i + 2]) < an.lv.thr) v++; }
          if (v > bv) { bv = v; bx = x; }
        }
        cuts.push(bx);
      }
      cuts.push(c.x1);
      for (let k = 0; k < n; k++) {
        const x0 = cuts[k], x1 = cuts[k + 1];
        const cs = [].concat(...c.lines.map(L => L.comps)).filter(q => { const cx = (q.x0 + q.x1) / 2; return cx > x0 + 2 && cx < x1 - 2; });
        out.push({ x0, x1, y0: c.y0, boxes: [{ x0, x1, y0: c.boxes[0].y0, y1: Math.max(...c.boxes.map(b => b.y1)) }], lines: E.buildLines(cs, 0), split: true });
      }
    }
    // μικρός πίνακας στην κορυφή (π.χ. συνέχεια μιας κατηγορίας σε νέα στήλη με 1-2 ονόματα)
    const top = out.length ? Math.min(...out.map(c => c.y0)) : 0;
    for (const s of lay.small || []) {
      const sw = s.x1 - s.x0;
      if (!out.length || sw < W * 0.6 || sw > W * 1.4 || Math.abs(s.y0 - top) > 40) continue;
      if (out.some(c => (s.x0 + s.x1) / 2 > c.x0 && (s.x0 + s.x1) / 2 < c.x1)) continue;
      if (!s.lines || !s.lines.length) continue;
      out.push({ x0: s.x0, x1: s.x1, y0: s.y0, boxes: [{ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 }], lines: s.lines, small: true });
    }
    out.sort((a, b) => a.x0 - b.x0);
    lay.cols = out;
    return lay;
  };
  F.preparePage = im => E.preparePage(im, F.layout);

  // Ζώνες κάθε στήλης: οι γραμμές του πίνακα (σκούρες σε όλο το πλάτος) χωρίζουν τη στήλη σε ζώνες.
  // Τίτλος κατηγορίας = ζώνη ύψους μίας σειράς, με γκρι φόντο ή/και κεντραρισμένο κείμενο.
  F.bands = function (pg, col) {
    const { w, g } = pg.im, thr = pg.an.lv.thr, faint = Math.max(thr, pg.an.lv.paper - 45), b = col.boxes[0];
    const xa = b.x0 + 6, xb = b.x1 - 6, cw = xb - xa;
    const cov = [], covFaint = [];
    for (let y = b.y0; y < b.y1; y++) {
      let n = 0, nf = 0;
      for (let x = xa; x < xb; x++) { const px = g[y * w + x]; if (px < thr) n++; if (px < faint) nf++; }
      cov.push(n / cw);
      covFaint.push(nf / cw);
    }
    const isRule = idx => cov[idx] >= 0.86 || (cov[idx] >= 0.65 && covFaint[idx] >= 0.90);
    const rules = []; let y = 0;
    while (y < cov.length) { if (!isRule(y)) { y++; continue; } let e = y; while (e < cov.length && isRule(e)) e++; rules.push({ y0: b.y0 + y, y1: b.y0 + e }); y = e; }
    if (!rules.length || rules[0].y0 - b.y0 > 6) rules.unshift({ y0: b.y0, y1: b.y0 + 1 });
    const bgOf = (y0, y1) => {      // φωτεινότητα φόντου (χωρίς το μελάνι) μέσα στη ζώνη
      let s = 0, n = 0;
      for (let yy = y0 + 2; yy < y1 - 2; yy++) for (let x = xa; x < xb; x += 2) { const v = g[yy * w + x]; if (v >= thr) { s += v; n++; } }
      return n ? s / n : 255;
    };
    // αχνές γραμμές πίνακα (λεπτές, μοιρασμένες σε δύο σειρές pixel) – αναζητούνται μόνο σε λευκές ζώνες,
    // όπου δεν υπάρχει γκρι κουκκιδωτό φόντο που θα τις μιμούνταν
    const all = rules.slice();
    for (let i = 1; i < rules.length; i++) {
      const y0 = rules[i - 1].y1, y1 = rules[i].y0;
      if (y1 - y0 < 30 || bgOf(y0, y1) < 222) continue;
      const c = yy => cov[yy - b.y0] || 0;
      for (let yy = y0 + 4; yy < y1 - 6; yy++) {
        // λεπτή γραμμή 1-3 σειρών, με κενό από πάνω και από κάτω (όχι κομμάτι έντονων γραμμάτων)
        for (const n of [1, 2, 3]) {
          let m = 0, sum = 0; for (let k = 0; k < n; k++) { m = Math.max(m, c(yy + k)); sum += c(yy + k); }
          const minM = n === 1 ? 0.6 : 0.5, minSum = n === 1 ? 0.8 : 0.95;
          if (m >= minM && sum >= minSum && c(yy - 1) < 0.3 && c(yy + n) < 0.3) { all.push({ y0: yy, y1: yy + n, weak: true }); yy += n + 2; break; }
        }
      }
    }
    all.sort((p, q) => p.y0 - q.y0);
    const bands = [];
    for (let i = 1; i < all.length; i++) {
      const y0 = all[i - 1].y1, y1 = all[i].y0;
      if (y1 - y0 < 8) continue;
      bands.push({ y0, y1, bg: bgOf(y0, y1), x0: b.x0, x1: b.x1 });
    }
    return { rules: all, bands };
  };

  // Είναι το κείμενο της ζώνης κεντραρισμένο (τίτλος) ή αρχίζει από αριστερά με «Ν.» (όνομα);
  function bandText(pg, band) {
    const rawCs = pg.an.glyphs.filter(k => { const cy = (k.y0 + k.y1) / 2, cx = (k.x0 + k.x1) / 2; return cy > band.y0 && cy < band.y1 && cx > band.x0 + 2 && cx < band.x1 - 2 && k.y1 - k.y0 >= 9; });
    if (!rawCs.length) return null;
    // Αγνοούμε λεπτά ίχνη 1-2px της κάθετης γραμμής του πίνακα κολλημένα στα άκρα
    const cleanCs = rawCs.filter(k => !((k.x1 - k.x0 <= 2) && (k.x0 - band.x0 < 10 || band.x1 - k.x1 < 10)));
    const cs = cleanCs.length ? cleanCs : rawCs;
    const x0 = Math.min(...cs.map(k => k.x0)), x1 = Math.max(...cs.map(k => k.x1));
    return { lm: x0 - band.x0, rm: band.x1 - x1, n: cs.length };
  }

  // Γραμμή κειμένου (σαν αυτές του buildLines) από τα γράμματα μέσα σε μια ζώνη τίτλου
  F.bandLine = function (pg, band) {
    const cs = pg.an.glyphs.filter(k => { const cy = (k.y0 + k.y1) / 2, cx = (k.x0 + k.x1) / 2; return cy > band.y0 && cy < band.y1 && cx > band.x0 + 2 && cx < band.x1 - 2; });
    const ls = E.buildLines(cs, 0);
    if (!ls.length) return null;
    ls.sort((a, b) => b.comps.length - a.comps.length);
    return ls[0];
  };

  // Τίτλος σε σκούρο κουκκιδωτό φόντο: κρατάμε μόνο το σκούρο μελάνι των γραμμάτων (διάμεσο φίλτρο 3x3 +
  // κατώφλι ανάμεσα σε γράμματα και κουκκίδες) και τον διαβάζουμε σαν κανονικό έντονο κείμενο.
  F.cleanBand = function (pg, band) {
    const { w, g } = pg.im;
    const x0 = band.x0 + 7, x1 = band.x1 - 7, y0 = band.y0 + 1, y1 = band.y1 - 1, bw = x1 - x0, bh = y1 - y0;
    const med = new Uint8Array(bw * bh);
    const win = new Array(9);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) win[k++] = g[(y0 + y + dy) * w + x0 + x + dx];
      win.sort((p, q) => p - q); med[y * bw + x] = win[4];
    }
    // κατώφλι Otsu στις τιμές της ζώνης
    const hist = new Float64Array(256); for (const v of med) hist[v]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, T = 100;
    for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = med.length - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; T = t; } }
    const out = { w: bw, h: bh, x0, y0, g: new Uint8Array(bw * bh), T };
    for (let i = 0; i < med.length; i++) out.g[i] = med[i] <= T ? Math.min(med[i], 60) : 255;
    return out;
  };
  // Ανάγνωση τίτλου: επιστρέφει { glyphs, li } με πρότυπα έντονων γραμμάτων
  F.readTitle = function (pg, band, tplB) {
    let im = pg.im, an = pg.an, L = null, shift = null;
    {
      const c = F.cleanBand(pg, band);
      // μικρή «σελίδα» μόνο με τον καθαρισμένο τίτλο, με περιθώριο λευκό
      const P = 12, W = c.w + 2 * P, Hh = c.h + 2 * P, gg = new Uint8Array(W * Hh).fill(255);
      for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) gg[(y + P) * W + x + P] = c.g[y * c.w + x];
      im = { w: W, h: Hh, g: gg };
      const bin = new Uint8Array(W * Hh); for (let i = 0; i < bin.length; i++) bin[i] = gg[i] < 128 ? 1 : 0;
      const lab = E.label(bin, W, Hh);
      const cs = lab.comps.slice(1).filter(k => k.n >= 6);
      an = { lv: { thr: 128, paper: 255, ink: 40 }, kill: new Uint8Array(W * Hh) };
      const ls = E.buildLines(cs, 0); ls.sort((a, b) => b.comps.length - a.comps.length);
      L = ls[0] || null; shift = { x: c.x0 - P, y: c.y0 - P };
    }
    if (!L) return null;
    const li = E.lineImage(im, an, L, 0);
    return { glyphs: tplB && tplB.length ? E.readLine(li, tplB) : [], li, shift, line: L };
  };

  // «Υπογραφή» εικόνας τίτλου: ο καθαρισμένος τίτλος (μαύρα γράμματα σε λευκό), θολωμένος και σε μισό μέγεθος.
  // Οι τίτλοι είναι κεντραρισμένοι σε στήλες ίδιου πλάτους, άρα ο ίδιος τίτλος δίνει σχεδόν ίδια εικόνα.
  F.SIG_W = 428; F.SIG_H = 25;
  // καθαρισμένος τίτλος σε σταθερό πλαίσιο, 1 = μελάνι (κεντραρισμένο στο κέντρο της ζώνης)
  F.titleBits = function (pg, band) {
    const c = F.cleanBand(pg, band);
    const W = F.SIG_W, Hh = F.SIG_H, out = new Uint8Array(W * Hh);
    const cx = c.w / 2, cy = c.h / 2;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const sx = Math.round(cx + (x - W / 2)), sy = Math.round(cy + (y - Hh / 2));
      if (sx >= 0 && sx < c.w && sy >= 0 && sy < c.h && c.g[sy * c.w + sx] < 128) out[y * W + x] = 1;
    }
    return out;
  };
  // υπογραφή: θόλωμα 3x3 (πλήρης ανάλυση) και μισή ανάλυση για γρήγορη προεπιλογή
  F.sigFromBits = function (bits) {
    const W = F.SIG_W, Hh = F.SIG_H, b = new Float32Array(W * Hh);
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < Hh && xx >= 0 && xx < W) { s += bits[yy * W + xx]; n++; } } b[y * W + x] = s / n; }
    const W2 = W >> 1, H2 = (Hh + 1) >> 1, h = new Float32Array(W2 * H2);
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { let s = 0, n = 0; for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const yy = 2 * y + dy, xx = 2 * x + dx; if (yy < Hh && xx < W) { s += b[yy * W + xx]; n++; } } h[y * W2 + x] = s / n; }
    return { full: b, half: h };
  };
  F.titleSig = (pg, band) => F.sigFromBits(F.titleBits(pg, band));
  function ncc(a, b, W, Hh, SY, SX) {
    let best = -1;
    for (let dy = -SY; dy <= SY; dy++) for (let dx = -SX; dx <= SX; dx++) {
      let sab = 0, saa = 0, sbb = 0, sa = 0, sb = 0, n = 0;
      for (let y = Math.max(0, -dy); y < Math.min(Hh, Hh - dy); y++) {
        const ra = y * W, rb = (y + dy) * W;
        for (let x = Math.max(0, -dx); x < Math.min(W, W - dx); x++) { const va = a[ra + x], vb = b[rb + x + dx]; sab += va * vb; saa += va * va; sbb += vb * vb; sa += va; sb += vb; n++; }
      }
      const r = (sab - sa * sb / n) / Math.sqrt((saa - sa * sa / n) * (sbb - sb * sb / n) + 1e-9);
      if (r > best) best = r;
    }
    return best;
  }
  F.sigSim = (a, b) => ncc(a.full, b.full, F.SIG_W, F.SIG_H, 3, 9);
  // ταξινόμηση γνωστών τίτλων: πρώτα γρήγορα σε μισή ανάλυση, μετά ακριβώς για τους 5 καλύτερους
  F.rankTitles = function (sig, exemplars) {
    const W2 = F.SIG_W >> 1, H2 = (F.SIG_H + 1) >> 1;
    const coarse = new Map();
    for (const e of exemplars) { const r = ncc(sig.half, e.sig.half, W2, H2, 2, 5); if (!coarse.has(e.t) || r > coarse.get(e.t)) coarse.set(e.t, r); }
    const top = Array.from(coarse).sort((p, q) => q[1] - p[1]).slice(0, 5).map(x => x[0]);
    const best = new Map();
    for (const e of exemplars) { if (!top.includes(e.t)) continue; const r = F.sigSim(sig, e.sig); if (!best.has(e.t) || r > best.get(e.t)) best.set(e.t, r); }
    return Array.from(best, ([t, r]) => ({ t, r })).sort((p, q) => q.r - p.r);
  };
  // απόφαση: τίτλος βέβαιος μόνο με υψηλή ομοιότητα και καθαρή διαφορά από τον δεύτερο
  F.decideTitle = function (ranked, targets) {
    const a = ranked[0], b = ranked[1] || { r: 0 };
    if (!a) return { t: null, sure: false };
    const tgt = targets && targets.includes(a.t);
    const sure = tgt ? (a.r >= 0.91 && a.r - b.r >= 0.06) : (a.r >= 0.86 && a.r - b.r >= 0.04);
    return { t: a.r >= 0.80 ? a.t : null, sure, r: a.r, second: b.t, r2: b.r };
  };

  // σύμβολα μετά τη θέση px στη γραμμή L της σελίδας, ως τη μεγάλη απόσταση (επόμενη λέξη)
  F.readDigits = function (pg, px, L, capH, digitT) {
    const { w, g } = pg.im, thr = pg.an.lv.thr, TW = digitT.TW, TH = digitT.TH;
    const cs = pg.an.glyphs.filter(c => c.x0 >= px - 1 && (c.y0 + c.y1) / 2 >= L.y0 - 4 && (c.y0 + c.y1) / 2 <= L.y1 + 4).sort((a, b) => a.x0 - b.x0);
    const groups = E.groupGlyphs(cs).filter(q => q.y1 - q.y0 >= capH * 0.5);
    let text = '', weak = false, last = null; const box = { x0: Infinity, x1: 0, y0: Infinity, y1: 0 };
    for (const q of groups) {
      if (last && q.x0 - last.x1 > capH * 0.9) break;
      if (!last && q.x0 - px > capH * 2) break;
      last = q;
      const qw = q.x1 - q.x0, qh = q.y1 - q.y0, img = new Float32Array(TW * TH);
      for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
        const sx = Math.min(w - 1, Math.floor(q.x0 + (x + 0.5) * qw / TW)), sy = Math.floor(q.y0 + (y + 0.5) * qh / TH);
        img[y * TW + x] = g[sy * w + sx] < thr ? 1 : 0;
      }
      const asp = qw / qh;
      let best = null, b2 = -1;
      for (const t of digitT.t) {
        let sab = 0, saa = 0, sbb = 0, sa = 0, sb = 0; const n = TW * TH;
        for (let i = 0; i < n; i++) { const a = img[i], b = t.d[i]; sab += a * b; saa += a * a; sbb += b * b; sa += a; sb += b; }
        const r = (sab - sa * sb / n) / Math.sqrt((saa - sa * sa / n) * (sbb - sb * sb / n) + 1e-9) - 0.6 * Math.abs(Math.log(asp / t.aspect));
        if (!best || r > best.r) { b2 = best ? best.r : -1; best = { ch: t.ch, r }; } else if (r > b2) b2 = r;
      }
      if (best.r < 0.55 || best.r - b2 < 0.05) weak = true;
      text += best.ch; if (F.keepImgs) (F.keepImgs.cur = F.keepImgs.cur || []).push({ img, asp });
      box.x0 = Math.min(box.x0, q.x0); box.x1 = Math.max(box.x1, q.x1); box.y0 = Math.min(box.y0, q.y0); box.y1 = Math.max(box.y1, q.y1);
    }
    return { text, weak, box };
  };
  // Ημερομηνία από την επικεφαλίδα («ΗΜΕΡΟΜΗΝΙΑ : 14/10/2026»). Η λέξη βρίσκεται με τα πρότυπα D (μικραίνοντας
  // την επικεφαλίδα στο μέγεθός τους) και τα ψηφία συγκρίνονται ένα-ένα με σχήματα ψηφίων (digitT).
  F.readDate = function (pg, tplD, digitT) {
    const top = Math.min(...pg.lay.cols.map(c => c.boxes[0].y0));
    const med = a => { a = a.slice().sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
    const cands = pg.lay.outLines.filter(L => L.y1 < top && L.x1 - L.x0 > 150);
    const out = [];
    for (const L of cands) {
      const ch = med(L.comps.filter(c => c.y1 - c.y0 >= 9).map(c => c.y1 - c.y0));
      if (!ch) continue;
      const s = 20 / ch, P = 8;
      const x0 = Math.max(0, L.x0 - P), y0 = Math.max(0, L.y0 - P), x1 = Math.min(pg.im.w, L.x1 + P), y1 = Math.min(pg.im.h, L.y1 + P);
      const r = E.resample(pg.im, x0, y0, x1, y1, s);
      const an = E.analyze(r);
      for (const l of E.buildOutside(an.glyphs)) {
        const li = E.lineImage(r, an, l, 0), gl = E.readLine(li, tplD), text = E.toText(gl);
        out.push({ text, glyphs: gl, line: L, li });
        const hm = /ΕΡ.{0,8}ΙΑ\s*:/.exec(text);
        if (!hm || !digitT) continue;
        const colon = text.indexOf(':', hm.index);
        let k = -1, pos = 0;
        for (let gi = 0; gi < gl.length; gi++) { while (text[pos] === ' ') pos++; if (pos === colon) { k = gi; break; } pos += gl[gi].ch.length; }
        if (k < 0) continue;
        const px = x0 + (li.x0 + gl[k].x + gl[k].w) / s;
        const dd = F.readDigits(pg, px, L, ch, digitT);
        if (F.debug) console.log('   date digits', dd.text);
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(dd.text);
        if (!m) continue;
        const d = +m[1], mo = +m[2], y = +m[3];
        if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && !F.noReturn) return { d, m: mo, y, weak: dd.weak, box: dd.box, line: L };
      }
    }
    return { d: null, tried: out.map(o => o.text), lines: out };
  };

  // Ωράριο από την επικεφαλίδα («ΩΡΑΡΙΟ : 05:30-13:00»): μετά την ημερομηνία βρίσκεται το «:» (δύο τελείες
  // τη μία πάνω από την άλλη) και τα 8 ψηφία που ακολουθούν διαβάζονται ένα-ένα.
  F.readHours = function (pg, date, digitT) {
    if (!date || !date.line || !date.box) return null;
    const { w, g } = pg.im, thr = pg.an.lv.thr, TW = digitT.TW, TH = digitT.TH, L = date.line;
    const capH = date.box.y1 - date.box.y0;
    const cs = pg.an.glyphs.filter(c => c.x0 > date.box.x1 + capH * 0.5 && (c.y0 + c.y1) / 2 >= L.y0 - 6 && (c.y0 + c.y1) / 2 <= L.y1 + 6).sort((a, b) => a.x0 - b.x0);
    const small = cs.filter(c => c.y1 - c.y0 < capH * 0.4 && c.x1 - c.x0 < capH * 0.4);
    let colonX = null;
    outer: for (const a of small) for (const b of small) if (a !== b && b.y0 > a.y1 && Math.abs((a.x0 + a.x1) - (b.x0 + b.x1)) / 2 < capH * 0.25 && b.y0 - a.y1 < capH * 0.8) { colonX = Math.max(a.x1, b.x1); break outer; }
    // το πρώτο «:» μετά την ημερομηνία είναι του «ΩΡΑΡΙΟ :»
    if (colonX === null) return null;
    const groups = cs.filter(c => c.x0 > colonX && c.y1 - c.y0 >= capH * 0.7).sort((a, b) => a.x0 - b.x0);
    let text = '', weak = false; const box = { x0: Infinity, x1: 0, y0: Infinity, y1: 0 };
    for (const q of groups.slice(0, 8)) {
      if (box.x1 && q.x0 - box.x1 > capH * 2.5) break;
      const qw = q.x1 - q.x0, qh = q.y1 - q.y0, img = new Float32Array(TW * TH);
      for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
        const sx = Math.min(w - 1, Math.floor(q.x0 + (x + 0.5) * qw / TW)), sy = Math.floor(q.y0 + (y + 0.5) * qh / TH);
        img[y * TW + x] = g[sy * w + sx] < thr ? 1 : 0;
      }
      const asp = qw / qh;
      let best = null, b2 = -1;
      for (const t of digitT.t) {
        let sab = 0, saa = 0, sbb = 0, sa = 0, sb = 0; const n = TW * TH;
        for (let i = 0; i < n; i++) { const a = img[i], b = t.d[i]; sab += a * b; saa += a * a; sbb += b * b; sa += a; sb += b; }
        const r = (sab - sa * sb / n) / Math.sqrt((saa - sa * sa / n) * (sbb - sb * sb / n) + 1e-9) - 0.6 * Math.abs(Math.log(asp / t.aspect));
        if (!best || r > best.r) { b2 = best ? best.r : -1; best = { ch: t.ch, r }; } else if (r > b2) b2 = r;
      }
      if (best.r < 0.55 || best.r - b2 < 0.05) weak = true;
      text += /\d/.test(best.ch) ? best.ch : '?';
      box.x0 = Math.min(box.x0, q.x0); box.x1 = Math.max(box.x1, q.x1); box.y0 = Math.min(box.y0, q.y0); box.y1 = Math.max(box.y1, q.y1);
    }
    const m = /^(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(text);
    if (!m || +m[1] > 23 || +m[2] > 59 || +m[3] > 23 || +m[4] > 59) return { text, weak: true, box, ok: false };
    return { from: m[1] + ':' + m[2], to: m[3] + ':' + m[4], text, weak, box, ok: true };
  };

  // Γνωστοί τίτλοι κατηγοριών (όπως τυπώνονται)
  F.TITLES = [
    'ΠΡΟΪΣΤΑΜΕΝΟΣ ΒΑΡΔΙΑΣ-ΕΠΙΘΕΩΡΗΣΗ', 'ΑΝ.ΠΡΟΪΣΤΑΜΕΝΟΣ ΒΑΡΔΙΑΣ-ΕΠΙΘΕΩΡΗΣΗ', 'ΒΟΗΘΟΣ ΠΡΟΪΣΤ. ΒΑΡΔΙΑΣ-ΕΠΙΘΕΩΡΗΣΗ',
    'ΒΟΗΘΟΣ ΑΞΙΩΜΑΤΙΚΟΥ ΥΠΗΡΕΣΙΑΣ', 'ΧΕΙΡ. ΣΥΣΤ. ΣΥΝΑΓΕΡΜΟΥ', 'ΤΗΛΕΦΩΝΗΤΗΣ',
    'ΓΡΑΜΜΑΤΕΙΑ', 'ΦΥΛΑΞΗ ΜΕΣΟΓΕΙΩΝ', 'ΦΥΛΑΞΗ ΑΜΥΓΔΑΛΕΖΑΣ', 'ΦΥΛΑΞΗ Δ.Ε.Ε. ΑΝΤΙΓΟΝΗΣ & Λ.ΑΘΗΝΩΝ', 'ΦΥΛΑΞΗ ΣΑΚΕΤΑ', 'ΦΥΛΑΞΗ ΚΕΡΑΝΗ',
    'ΣΕΜΙΝΑΡΙΟ-ΕΚΠΑΙΔΕΥΣΗ', 'ΣΕΜΙΝΑΡΙΟ ΑΥΤ/ΝΣΑΣ-ΑΥΤΟΠ/ΣΙΑΣ', 'ΕΞΕΤΑΣΕΙΣ ΠΡΕΣΒΕΙΑΣ', 'ΜΕΤΡΑ', 'ΑΠΟΣΠΑΣΗ', 'ΔΙΑΘΕΣΗ', 'ΔΙΚΑΣΤΗΡΙΟ ΜΑΡΤΥΡΑΣ',
    'ΠΡΟΣΩΡΙΝΗ ΜΕΤΑΚΙΝΗΣΗ', 'ΠΡΟΣΩΡΙΝΗ ΜΕΤΑΚΙΝΗΣΗ - ΑΜΥΓΔΑΛΕΖΑ', 'ΑΔΕΙΑ ΚΑΝΟΝΙΚΗ', 'ΑΔΕΙΑ ΒΡΑΧΕΙΑ', 'ΕΙΔΙΚΗ ΑΔΕΙΑ ΑΝΑΤΡΟΦΗΣ ΤΕΚΝΟΥ',
    'ΕΙΔ.ΑΔΕΙΑ (ΑΡ.24 Π.Δ.75/16)', 'ΑΔΕΙΑ ΑΙΜΟΔΟΤΙΚΗ', 'ΑΔΕΙΑ ΚΥΗΣΗΣ-ΛΟΧΕΙΑΣ', 'ΑΔΕΙΑ ΣΥΝΔΙΚΑΛΙΣΤΙΚΗ',
    'ΕΛΕΥΘΕΡΟΣ ΥΠΗΡΕΣΙΑΣ', 'ΑΔΕΙΑ ΑΝΑΡΡΩΤΙΚΗ', 'ΑΔΕΙΑ ΜΑΚΡΑ ΑΝΑΡΡΩΤΙΚΗ', 'ΑΔΕΙΑ ΜΑΚΡΑΣ ΑΝΑΡΡΩΤΙΚΗΣ', 'ΑΔΕΙΑ ΑΣΘΕΝΕΙΑΣ ΤΕΚΝΟΥ', 'ΔΙΑΘΕΣΙΜΟΤΗΤΑ',
    'ΗΜΕΡΗΣΙΑ ΑΝΑΠΑΥΣΗ', 'ΔΙΑΘΕΣΗ ΤΚΕ-ΤΗΛΕΦΩΝΗΤΗΣ', 'ΔΙΑΘΕΣΗ ΤΚΕ-ΓΡΑΜΜΑΤΕΙΑ', 'ΔΙΑΘΕΣΗ ΤΚΕ-ΕΚΠΑΙΔΕΥΣΗ ΤΗΛΕΦΩΝΗΤΗΣ', 'ΔΙΑΘΕΣΗ ΤΚΕ (ΚΩΛΥΟΜΕΝΟΙ)',
    'ΔΙΑΓΡΑΦΗ ΛΟΓΩ ΣΥΝΤΑΞΙΟΔΟΤΗΣΗΣ', 'ΔΙΑΓΡΑΦΗ', 'ΕΝΔΕΙΞΗ ΑΝΑΡ. ΑΔΕΙΑΣ'
  ];
  F.byCharB = function (tpls) { const m = {}; for (const t of tpls) if (!t.rep && t.st === 'B') (m[t.ch] = m[t.ch] || []).push(t); return m; };
  // Ποιος γνωστός τίτλος ταιριάζει καλύτερα στην εικόνα (υποχρεωτική ευθυγράμμιση κάθε υποψηφίου)
  F.matchTitle = function (r, byChar, list) {
    const P = E.P, li = r.li, key = s => Array.from(s.replace(/ /g, ''));
    const g = r.glyphs; if (!g.length) return null;
    const x0 = Math.max(0, g[0].x - 4), x1 = Math.min(li.w, g[g.length - 1].x + g[g.length - 1].w + 4);
    const total = al => { let s = al.cost; for (let i = 0; i < al.glyphs.length; i++) s += P.lambda * Math.min(1, P.lamK + al.glyphs[i].t.t2 / 12); return s; };
    const w = x1 - x0, H = E.H;
    const sub = { w, ink: new Float32Array(w * H), colE: new Float32Array(w + 1), rmin: li.rmin, rmax: li.rmax };
    for (let rr = 0; rr < H; rr++) for (let u = 0; u < w; u++) sub.ink[rr * w + u] = li.ink[rr * li.w + x0 + u];
    for (let u = 0; u < w; u++) sub.colE[u + 1] = sub.colE[u] + (li.colE[x0 + u + 1] - li.colE[x0 + u]);
    const res = [];
    for (const t of list || F.TITLES) {
      const cs = key(t); if (cs.some(c => !byChar[c])) continue;
      const al = E.forceAlign(sub, cs, byChar, null, 400);
      if (al) res.push({ t, cost: total(al), per: total(al) / cs.length });
    }
    res.sort((a, b) => a.cost - b.cost);
    return res;
  };

  // Βαθμοί όπως γράφονται στο έντυπο
  F.RANKS = ['Υ/Α', 'Υ/Β', 'Α/Α', 'Α/Β', 'ΑΝΘ/ΜΟΣ', 'ΑΡΧ/ΚΑΣ', 'ΑΣΤ/ΚΑΣ', 'ΥΠΑΡΧ/ΚΑΣ', 'ΕΙΔ.ΦΡ.', 'ΑΝΘ/ΣΤΗΣ', 'ΥΠ/ΓΟΣ', 'ΑΣΤ/ΦΥΛ', 'ΣΥΝ/ΚΑΣ'];
  // «12. ΑΡΧ/ΚΑΣ ΕΠΩΝΥΜΟ ΟΝΟΜ.» -> { num, rank, surname, first, sTok, firstTok, ... }
  F.parseEntry = function (glyphs) {
    const out = { ok: true, noisy: false, num: null, numText: '', rank: '', rankKnown: false, surname: '', first: '' };
    const isL = g => /[Α-ΩΪΫ]/.test(g.ch);
    let toks = E.tokens(glyphs);
    if (!toks.length) { out.ok = false; return out; }
    let k = 0;
    // αριθμός «Ν.»
    let t0 = toks[0].text.replace(/^Ι(?=\d)|(?<=\d)Ι/g, '1');          // «1» που διαβάστηκε «Ι» μέσα σε αριθμό
    if (/^[ΙΛ][.,:]?$/.test(t0) && toks[1] && E.fuzzy(toks[1].text, F.RANKS, 2)) t0 = '1.';
    const m = /^(\d{1,2})[.,:]?$/.exec(t0);
    if (m) { out.num = +m[1]; out.numText = t0; k = 1; }
    else if (/^[\d.,:]+$/.test(toks[0].text)) { out.numText = toks[0].text; k = 1; out.noisy = true; }
    // βαθμός: το επόμενο κομμάτι (ή η αρχή του, αν κόλλησε με το επώνυμο)
    let ns = toks[k] ? toks[k].i0 : glyphs.length;
    if (toks[k]) {
      const t = toks[k].text, fr = E.fuzzy(t, F.RANKS, 2);
      if (fr) { out.rank = fr; out.rankKnown = true; ns = toks[k].i1 + 1; }
      else {
        const pairFr = toks[k + 1] && (t.length + toks[k + 1].text.length <= 10)
          ? E.fuzzy(t + toks[k + 1].text, F.RANKS, 2)
          : null;
        if (pairFr) {
          out.rank = pairFr; out.rankKnown = true; ns = toks[k + 1].i1 + 1; out.noisy = true;
        } else {
          for (const rk of F.RANKS) { const n = Array.from(rk).length, head = Array.from(t).slice(0, n).join(''); if (Array.from(t).length > n && E.lev(head, rk) <= 1) { out.rank = rk; out.rankKnown = true; ns = toks[k].i0 + n; out.noisy = true; break; } }
          if (!out.rankKnown) { out.rank = t; ns = toks[k].i1 + 1; }
        }
      }
    }
    // επώνυμο και σύντμηση ονόματος (τελευταία λέξη με τελεία)
    let e = glyphs.length - 1;
    while (e >= ns && !isL(glyphs[e])) e--;
    if (e < ns) { out.ok = false; return out; }
    // Αν υπάρχει ήδη τελεία σύντμησης ονόματος (π.χ. «ΤΣΑΤΣΟΣ ΑΛΕΞ.Ι Ι /») και μετά από αυτήν υπάρχουν μόνο 1-3 σκόρπιοι χαρακτήρες στυλό, κόβουμε εκεί.
    for (let d = e - 1; d >= Math.max(ns + 4, e - 4); d--) {
      if (glyphs[d].ch === '.' && isL(glyphs[d - 1])) {
        const afterLetters = glyphs.slice(d + 1, e + 1).filter(isL).length;
        if (afterLetters <= 2) {
          let bf = d - 1;
          while (bf - 1 >= ns && isL(glyphs[bf - 1]) && glyphs[bf].x - (glyphs[bf - 1].x + glyphs[bf - 1].w) < E.spaceThr(glyphs[bf - 1], glyphs[bf])) bf--;
          if (bf > ns && (d - bf) >= 2 && (d - bf) <= 5) {
            e = d - 1;
            out.noisy = true;
            break;
          }
        }
      }
    }
    let fs = e;
    while (fs - 1 >= ns && isL(glyphs[fs - 1]) && glyphs[fs].x - (glyphs[fs - 1].x + glyphs[fs - 1].w) < E.spaceThr(glyphs[fs - 1], glyphs[fs])) fs--;
    if (e - fs + 1 > 5 || fs === ns) { if (e - ns + 1 >= 7) { fs = e - 3; out.noisy = true; } else fs = -1; }
    if (fs > ns) { out.first = glyphs.slice(fs, e + 1).map(g => g.ch).join('') + '.'; out.firstTok = { i0: fs, i1: e, x0: glyphs[fs].x, x1: glyphs[e].x + glyphs[e].w }; }
    else fs = e + 1;
    let s0 = ns, s1 = fs - 1;
    while (s0 <= s1 && !isL(glyphs[s0])) { s0++; out.noisy = true; }
    while (s1 >= s0 && !isL(glyphs[s1])) { s1--; out.noisy = true; }
    if (s1 < s0) { out.ok = false; return out; }
    let sn = '';
    for (let i = s0; i <= s1; i++) {
      const g = glyphs[i];
      if (/[.:,']/.test(g.ch)) { out.noisy = true; continue; }
      if (sn) { let p = i - 1; while (p >= s0 && /[.:,']/.test(glyphs[p].ch)) p--; if (g.x - (glyphs[p].x + glyphs[p].w) >= E.spaceThr(glyphs[p], g) && !/-$/.test(sn) && g.ch !== '-') sn += ' '; }
      sn += g.ch;
    }
    out.surname = sn;
    out.sTok = { i0: s0, i1: s1, x0: glyphs[s0].x, x1: glyphs[s1].x + glyphs[s1].w };
    return out;
  };

  // Στήλες -> σειρά στοιχείων: {type:'title', band} ή {type:'entry', line}
  F.structure = function (pg) {
    const cols = [];
    pg.lay.cols.forEach((col, ci) => {
      const { bands, rules } = F.bands(pg, col);
      const tall = bands.filter(b => b.y1 - b.y0 > 40).map(b => b.bg).sort((a, c) => a - c);
      const white = tall.length ? tall[tall.length >> 1] : 250;
      for (const b of bands) {
        const hgt = b.y1 - b.y0, t = bandText(pg, b);
        b.dark = white - b.bg;
        b.centered = !!t && t.lm >= 12 && Math.abs(t.lm - t.rm) <= 30;
        b.text = t;
        b.title = hgt >= 16 && hgt <= 36 && (b.dark >= 18 || (b.dark >= 2 && b.centered) || (b.centered && t.lm >= 14));
      }
      const titles = bands.filter(b => b.title);
      const items = titles.map(t => ({ type: 'title', y: t.y0, band: t, col: ci }));
      const bottomY = rules.length >= 2 && col.boxes[0].y1 - rules[rules.length - 1].y1 >= 22
        ? rules[rules.length - 1].y0
        : Infinity;
      for (const L of col.lines) {
        const cy = (L.y0 + L.y1) / 2;
        if (cy > bottomY) continue;
        if (titles.some(t => cy >= t.y0 - 2 && cy <= t.y1 + 2)) continue;     // γραμμή μέσα σε τίτλο
        if (!L.comps.some(c => c.y1 - c.y0 >= 9)) continue;                  // μόνο κουκκίδες/θόρυβος
        items.push({ type: 'entry', y: L.y0, line: L, col: ci });
      }
      items.sort((a, b) => a.y - b.y);
      cols.push({ col, items, rules, bands, white });
    });
    return cols;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = F; else root.FORM = F;
})(typeof self !== 'undefined' ? self : this);
