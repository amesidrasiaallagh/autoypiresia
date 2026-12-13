/* Μηχανή ανάγνωσης για το έντυπο «Υπηρεσία Περιπολικών» (σκαναρισμένο, γραμματοσειρά Tahoma).
   Δουλεύει με σύγκριση σχημάτων γραμμάτων (πρότυπα) – δεν «μαντεύει» λέξεις.
   Ίδιο αρχείο τρέχει σε Node (ανάπτυξη/εκπαίδευση) και στον browser. */
(function (root) {
  'use strict';
  const E = {};

  // ---------------------------------------------------------------- image basics
  // RGBA -> gray. Έγχρωμο μελάνι (π.χ. μπλε στυλό) αφαιρείται και σημειώνεται.
  E.fromRGBA = function (rgba, w, h, channels) {
    channels = channels || 4;
    const g = new Uint8Array(w * h);
    const col = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < w * h; i++, p += channels) {
      const r = rgba[p], gg = rgba[p + 1], b = rgba[p + 2];
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      let v = (r * 299 + gg * 587 + b * 114) / 1000;
      if (mx - mn > 40 && mx > 90) { col[i] = 1; v = 255; }
      g[i] = v;
    }
    // ξεθωριασμένα άκρα της πένας: γείτονες έγχρωμων με μέτρια απόχρωση
    for (let pass = 0; pass < 2; pass++) {
      const add = [];
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (col[i]) continue;
        if (!(col[i - 1] || col[i + 1] || col[i - w] || col[i + w])) continue;
        const p = i * channels;
        const r = rgba[p], gg = rgba[p + 1], b = rgba[p + 2];
        if (Math.max(r, gg, b) - Math.min(r, gg, b) > 22) add.push(i);
      }
      for (const i of add) { col[i] = 1; g[i] = 255; }
    }
    return { w, h, g, col };
  };

  // περιστροφή κατά k*90° δεξιόστροφα
  E.rot90 = function (im, k) {
    k = ((k % 4) + 4) % 4;
    if (k === 0) return im;
    const { w, h, g, col } = im;
    const W = (k % 2) ? h : w, H = (k % 2) ? w : h;
    const G = new Uint8Array(W * H), C = col ? new Uint8Array(W * H) : null;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let X, Y;
      if (k === 1) { X = h - 1 - y; Y = x; }
      else if (k === 2) { X = w - 1 - x; Y = h - 1 - y; }
      else { X = y; Y = w - 1 - x; }
      G[Y * W + X] = g[y * w + x];
      if (C) C[Y * W + X] = col[y * w + x];
    }
    return { w: W, h: H, g: G, col: C };
  };

  // διγραμμική αναδειγματοληψία περιοχής (x0,y0,x1,y1) με συντελεστή s
  E.resample = function (im, x0, y0, x1, y1, s) {
    const sw = x1 - x0, sh = y1 - y0;
    const W = Math.max(1, Math.round(sw * s)), H = Math.max(1, Math.round(sh * s));
    const G = new Uint8Array(W * H);
    const inv = 1 / s;
    if (s >= 1) {
      for (let Y = 0; Y < H; Y++) {
        const fy = Math.min(sh - 1, Math.max(0, (Y + 0.5) * inv - 0.5));
        const ya = Math.floor(fy), yb = Math.min(sh - 1, ya + 1), ty = fy - ya;
        for (let X = 0; X < W; X++) {
          const fx = Math.min(sw - 1, Math.max(0, (X + 0.5) * inv - 0.5));
          const xa = Math.floor(fx), xb = Math.min(sw - 1, xa + 1), tx = fx - xa;
          const a = im.g[(y0 + ya) * im.w + x0 + xa], b = im.g[(y0 + ya) * im.w + x0 + xb];
          const c = im.g[(y0 + yb) * im.w + x0 + xa], d = im.g[(y0 + yb) * im.w + x0 + xb];
          G[Y * W + X] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty + 0.5;
        }
      }
    } else { // σμίκρυνση: μέσος όρος επιφάνειας
      for (let Y = 0; Y < H; Y++) {
        const ya = Y * inv, yb = Math.min(sh, (Y + 1) * inv);
        for (let X = 0; X < W; X++) {
          const xa = X * inv, xb = Math.min(sw, (X + 1) * inv);
          let sum = 0, area = 0;
          for (let yy = Math.floor(ya); yy < Math.ceil(yb); yy++) {
            const wy = Math.min(yb, yy + 1) - Math.max(ya, yy);
            if (wy <= 0) continue;
            for (let xx = Math.floor(xa); xx < Math.ceil(xb); xx++) {
              const wx = Math.min(xb, xx + 1) - Math.max(xa, xx);
              if (wx <= 0) continue;
              sum += im.g[(y0 + yy) * im.w + x0 + xx] * wx * wy; area += wx * wy;
            }
          }
          G[Y * W + X] = area ? sum / area + 0.5 : 255;
        }
      }
    }
    return { w: W, h: H, g: G };
  };

  // περιστροφή κατά μικρή γωνία (μοίρες) γύρω από το κέντρο, διγραμμικά
  E.rotateSmall = function (im, deg) {
    const { w, h, g } = im, G = new Uint8Array(w * h).fill(255);
    const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cx = w / 2, cy = h / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = ca * (x - cx) + sa * (y - cy) + cx, sy = -sa * (x - cx) + ca * (y - cy) + cy;
      const xa = Math.floor(sx), ya = Math.floor(sy);
      if (xa < 0 || ya < 0 || xa >= w - 1 || ya >= h - 1) continue;
      const tx = sx - xa, ty = sy - ya, i = ya * w + xa;
      G[y * w + x] = (g[i] * (1 - tx) + g[i + 1] * tx) * (1 - ty) + (g[i + w] * (1 - tx) + g[i + w + 1] * tx) * ty + 0.5;
    }
    let C = null;
    if (im.col) {
      C = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const sx = Math.round(ca * (x - cx) + sa * (y - cy) + cx), sy = Math.round(-sa * (x - cx) + ca * (y - cy) + cy);
        if (sx >= 0 && sy >= 0 && sx < w && sy < h) C[y * w + x] = im.col[sy * w + sx];
      }
    }
    return { w, h, g: G, col: C };
  };

  // κατώφλι: μέσο μεταξύ τυπικού «χαρτιού» και τυπικού «μελανιού»
  E.levels = function (im) {
    const hist = new Float64Array(256);
    for (let i = 0; i < im.g.length; i += 3) hist[im.g[i]]++;
    let tot = 0; for (let i = 0; i < 256; i++) tot += hist[i];
    // χαρτί = κορυφή του ιστογράμματος στα φωτεινά
    let paper = 255, best = -1;
    for (let i = 128; i < 256; i++) if (hist[i] > best) { best = hist[i]; paper = i; }
    // μελάνι = το 1.5% πιο σκούρων pixel (διάμεσος αυτών)
    let acc = 0, ink = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= tot * 0.012) { ink = i; break; } }
    return { paper, ink, thr: Math.round(ink + (paper - ink) * 0.55) };
  };

  // ---------------------------------------------------------------- connected components
  // επιστρέφει {lab:Int32Array, comps:[{x0,y0,x1,y1,n}]} (8-γειτονία). x1,y1 αποκλειστικά.
  E.label = function (bin, w, h) {
    const lab = new Int32Array(w * h);
    const comps = [null];
    const stack = new Int32Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (!bin[s] || lab[s]) continue;
      const id = comps.length;
      let sp = 0; stack[sp++] = s; lab[s] = id;
      let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p - x) / w;
        n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (bin[q] && !lab[q]) { lab[q] = id; stack[sp++] = q; }
          }
        }
      }
      comps.push({ id, x0, y0, x1: x1 + 1, y1: y1 + 1, n });
    }
    return { lab, comps };
  };

  // ---------------------------------------------------------------- page analysis
  const FRAME_W = 90, FRAME_H = 60, RUN = 34;

  // Βρίσκει πλαίσια (κουτιά), αφαιρεί τις γραμμές τους, επιστρέφει δυαδική εικόνα μόνο με κείμενο.
  E.analyze = function (im, thrOverride) {
    const { w, h, g } = im;
    const lv = E.levels(im);
    if (thrOverride) lv.thr = thrOverride;
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) bin[i] = g[i] < lv.thr ? 1 : 0;
    const { lab, comps } = E.label(bin, w, h);
    const boxes = [];
    const vLines = [];
    const kill = new Uint8Array(w * h);
    for (let c = 1; c < comps.length; c++) {
      const k = comps[c], cw = k.x1 - k.x0, ch = k.y1 - k.y0;
      if (cw <= FRAME_W && ch <= FRAME_H) continue;
      k.frame = true;
      const touchesEdge = k.x0 <= 6 || k.x1 >= w - 6 || k.y0 <= 6 || k.y1 >= h - 6;
      const pageBorder =
        (cw > w * 0.97 && ch > h * 0.97) ||
        (touchesEdge &&
          ((cw > w * 0.65 && ch > h * 0.85) ||
            (cw > w * 0.94 && ch > h * 0.55) ||
            (ch > h * 0.94 && cw > w * 0.55))); // σκιά/περίγραμμα άκρης σάρωσης, όχι κουτί του εντύπου
      if (cw > w * 0.15 && ch > 50 && !pageBorder) boxes.push({ x0: k.x0, y0: k.y0, x1: k.x1, y1: k.y1 });
      else if (!pageBorder && cw <= w * 0.15 && ch > h * 0.08 && cw < 40 && k.x0 > 18 && k.x1 < w - 18) vLines.push(k);
      // οριζόντιες διαδρομές
      for (let y = k.y0; y < k.y1; y++) {
        let x = k.x0;
        while (x < k.x1) {
          if (lab[y * w + x] !== c) { x++; continue; }
          let e = x; while (e < k.x1 && lab[y * w + e] === c) e++;
          if (e - x >= RUN) for (let i = x; i < e; i++) {
            kill[y * w + i] = 1;
            if (y > 0) kill[(y - 1) * w + i] = 1;
            if (y < h - 1) kill[(y + 1) * w + i] = 1;
          }
          x = e;
        }
      }
      // κάθετες διαδρομές
      for (let x = k.x0; x < k.x1; x++) {
        let y = k.y0;
        while (y < k.y1) {
          if (lab[y * w + x] !== c) { y++; continue; }
          let e = y; while (e < k.y1 && lab[e * w + x] === c) e++;
          if (e - y >= RUN) for (let i = y; i < e; i++) {
            kill[i * w + x] = 1;
            if (x > 0) kill[i * w + x - 1] = 1;
            if (x < w - 1) kill[i * w + x + 1] = 1;
          }
          y = e;
        }
      }
    }
    // Επέκταση πλαισίου σε αποκομμένη κάθετη γραμμή περιγράμματος (π.χ. αχνή αριστερή/δεξιά άκρη σάρωσης)
    for (const b of boxes) {
      for (const v of vLines) {
        const ovY = Math.min(b.y1, v.y1) - Math.max(b.y0, v.y0);
        if (ovY <= 80) continue;
        const leftGap = b.x0 - v.x1;
        if (leftGap >= 0 && leftGap <= 120 && b.x1 - v.x0 <= w * 0.45) {
          const overlapsOther = boxes.some(o => o !== b && o.x1 > v.x0 + 10 && o.x0 < b.x0 && Math.min(o.y1, b.y1) - Math.max(o.y0, b.y0) > 40);
          if (!overlapsOther) b.x0 = Math.min(b.x0, v.x0);
        }
        const rightGap = v.x0 - b.x1;
        if (rightGap >= 0 && rightGap <= 120 && v.x1 - b.x0 <= w * 0.45) {
          const overlapsOther = boxes.some(o => o !== b && o.x0 < v.x1 - 10 && o.x1 > b.x1 && Math.min(o.y1, b.y1) - Math.max(o.y0, b.y0) > 40);
          if (!overlapsOther) b.x1 = Math.max(b.x1, v.x1);
        }
      }
    }
    // αχνές οριζόντιες διαχωριστικές γραμμές μέσα στα κουτιά (σπασμένες από το κατώφλι)
    const faint = lv.paper - 45;
    for (const b of boxes) {
      const bw = b.x1 - b.x0 - 12;
      if (bw < 100) continue;
      const rowCov = new Float32Array(b.y1 - b.y0);
      for (let y = b.y0; y < b.y1; y++) { let n = 0; for (let x = b.x0 + 6; x < b.x1 - 6; x++) if (g[y * w + x] < faint) n++; rowCov[y - b.y0] = n / bw; }
      let y = 0;
      while (y < rowCov.length) {
        if (rowCov[y] < 0.7) { y++; continue; }
        let e = y; while (e < rowCov.length && rowCov[e] >= 0.7) e++;
        if (e - y <= 5) for (let yy = Math.max(0, y - 1); yy < Math.min(rowCov.length, e + 1); yy++) for (let x = b.x0; x < b.x1; x++) kill[(b.y0 + yy) * w + x] = 1;
        y = e;
      }
    }
    const text = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) text[i] = bin[i] && !kill[i] ? 1 : 0;
    // ό,τι απέμεινε από πλαίσια: κράτα μόνο κομμάτια σε μέγεθος γράμματος
    const r2 = E.label(text, w, h);
    const glyphs = [];
    for (let c = 1; c < r2.comps.length; c++) {
      const k = r2.comps[c], cw = k.x1 - k.x0, ch = k.y1 - k.y0;
      if (cw > FRAME_W || ch > FRAME_H) continue;      // λογότυπο κ.λπ.
      if (k.n < 3) continue;                            // κόκκος
      if (ch <= 3 && cw >= 12) {                        // υπόλειμμα οριζόντιας διαχωριστικής γραμμής
        for (let y = Math.max(0, k.y0 - 1); y < Math.min(h, k.y1 + 1); y++) for (let x = k.x0; x < k.x1; x++) kill[y * w + x] = 1;
        continue;
      }
      glyphs.push(k);
    }
    // συγχώνευση κουτιών που το ένα περιέχει το άλλο
    boxes.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
    const keep = [];
    for (const b of boxes) {
      if (keep.some(k => b.x0 >= k.x0 - 3 && b.x1 <= k.x1 + 3 && b.y0 >= k.y0 - 3 && b.y1 <= k.y1 + 3)) continue;
      keep.push(b);
    }
    if (!keep.length && !thrOverride && lv.paper > lv.ink + 24) {
      const softThr = Math.min(lv.paper - 16, Math.round(lv.ink + (lv.paper - lv.ink) * 0.72));
      if (softThr > lv.thr) {
        const retry = E.analyze(im, softThr);
        if (retry.boxes.length > 0) return retry;
      }
    }
    return { lv, bin, text, lab: r2.lab, glyphs, boxes: keep, kill };
  };

  // Χωρίζει τα γράμματα μιας περιοχής σε γραμμές κειμένου.
  // comps: λίστα συνιστωσών· επιστρέφει [{y0,y1,x0,x1,comps:[...]}] από πάνω προς τα κάτω.
  E.buildLines = function (comps, maxGap) {
    const tall = comps.filter(c => c.y1 - c.y0 >= 7);
    if (!tall.length) return [];
    let ymin = Infinity, ymax = 0;
    for (const c of tall) { if (c.y0 < ymin) ymin = c.y0; if (c.y1 > ymax) ymax = c.y1; }
    const cov = new Int32Array(ymax - ymin + 1);
    for (const c of tall) for (let y = c.y0; y < c.y1; y++) cov[y - ymin]++;
    let bands = [];
    let s = -1;
    for (let i = 0; i <= cov.length; i++) {
      const on = i < cov.length && cov[i] > 0;
      if (on && s < 0) s = i;
      if (!on && s >= 0) { bands.push({ y0: ymin + s, y1: ymin + i }); s = -1; }
    }
    // σπάσιμο υπερβολικά ψηλών ζωνών στο σημείο ελάχιστης κάλυψης
    const hs = bands.map(b => b.y1 - b.y0).sort((a, b) => a - b);
    const med = hs[hs.length >> 1];
    let changed = true, guard = 0;
    while (changed && guard++ < 50) {
      changed = false;
      const out = [];
      for (const b of bands) {
        const bh = b.y1 - b.y0;
        if (bh > Math.max(30, med * 2.1)) {
          let bi = -1, bv = Infinity;
          for (let y = b.y0 + Math.floor(bh * 0.3); y < b.y1 - Math.floor(bh * 0.3); y++) {
            if (cov[y - ymin] < bv) { bv = cov[y - ymin]; bi = y; }
          }
          if (bi > 0 && bv <= 2) { out.push({ y0: b.y0, y1: bi }, { y0: bi, y1: b.y1 }); changed = true; continue; }
        }
        out.push(b);
      }
      bands = out;
    }
    const lines = bands.map(b => ({ y0: b.y0, y1: b.y1, comps: [] }));
    for (const c of comps) {
      const cy = (c.y0 + c.y1) / 2;
      let best = null, bd = Infinity;
      for (const L of lines) {
        const d = cy < L.y0 ? L.y0 - cy : cy > L.y1 ? cy - L.y1 : 0;
        if (d < bd) { bd = d; best = L; }
      }
      if (best && bd <= 3) best.comps.push(c);
    }
    // οριζόντιο σπάσιμο σε τμήματα αν υπάρχει κενό > maxGap (για την επικεφαλίδα)
    const out = [];
    for (const L of lines) {
      L.comps.sort((a, b) => a.x0 - b.x0);
      if (!L.comps.some(c => c.y1 - c.y0 >= 7)) continue;
      let cur = [], right = -Infinity;
      for (const c of L.comps) {
        if (cur.length && maxGap && c.x0 - right > maxGap) { out.push(mk(cur)); cur = []; right = -Infinity; }
        cur.push(c); if (c.x1 > right) right = c.x1;
      }
      if (cur.length) out.push(mk(cur));
    }
    function mk(cs) {
      let x0 = Infinity, x1 = 0, y0 = Infinity, y1 = 0;
      for (const c of cs) { if (c.x0 < x0) x0 = c.x0; if (c.x1 > x1) x1 = c.x1; if (c.y0 < y0) y0 = c.y0; if (c.y1 > y1) y1 = c.y1; }
      return { x0, x1, y0, y1, comps: cs };
    }
    return out.filter(L => L.comps.some(c => c.y1 - c.y0 >= 7));
  };

  // Συνενώνει συνιστώσες που ανήκουν στο ίδιο γράμμα (Ξ, :, τόνοι) -> ομάδες από αριστερά προς τα δεξιά
  E.groupGlyphs = function (comps) {
    const cs = comps.slice().sort((a, b) => a.x0 - b.x0);
    const groups = [];
    for (const c of cs) {
      let merged = false;
      for (let i = groups.length - 1; i >= 0 && i >= groups.length - 3; i--) {
        const gq = groups[i];
        const ov = Math.min(gq.x1, c.x1) - Math.max(gq.x0, c.x0);
        const mw = Math.min(gq.x1 - gq.x0, c.x1 - c.x0);
        if (ov >= 0.5 * mw && ov >= 1) {
          gq.x0 = Math.min(gq.x0, c.x0); gq.x1 = Math.max(gq.x1, c.x1);
          gq.y0 = Math.min(gq.y0, c.y0); gq.y1 = Math.max(gq.y1, c.y1);
          gq.ids.push(c.id); gq.n += c.n; merged = true; break;
        }
      }
      if (!merged) groups.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, ids: [c.id], n: c.n });
    }
    groups.sort((a, b) => a.x0 - b.x0);
    return groups;
  };

  // Δομή σελίδας: στήλες (κέντρα) από τα μεγάλα κουτιά, γραμμές ανά κουτί, και γραμμές εκτός κουτιών.
  E.layout = function (im, an) {
    const { w, h } = im;
    const boxes = an.boxes.slice();
    const inBox = b => c => { const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2; return cx >= b.x0 && cx < b.x1 && cy >= b.y0 && cy < b.y1; };
    const used = new Set();
    for (const b of boxes) {
      const cs = an.glyphs.filter(inBox(b));
      cs.forEach(c => used.add(c));
      b.lines = E.buildLines(cs, 0);
    }
    const outside = an.glyphs.filter(c => !used.has(c));
    // εκτός κουτιών: πρώτα ομαδοποίηση σε οριζόντιες ζώνες ανά «νησίδα» x
    const outLines = E.buildOutside(outside);
    // στήλες: κουτιά με επικάλυψη στον άξονα x, εξαιρείται το μικρό κουτί των γενικών συνόλων
    const main = boxes.filter(b => (b.y1 - b.y0) > h * 0.08);
    const small = boxes.filter(b => !main.includes(b));
    main.sort((a, b) => a.x0 - b.x0);
    const cols = [];
    for (const b of main) {
      const cx = (b.x0 + b.x1) / 2;
      const c = cols.find(c => cx > c.x0 && cx < c.x1);
      if (c) { c.boxes.push(b); c.x0 = Math.min(c.x0, b.x0); c.x1 = Math.max(c.x1, b.x1); }
      else cols.push({ x0: b.x0, x1: b.x1, boxes: [b] });
    }
    for (const c of cols) {
      c.boxes.sort((a, b) => a.y0 - b.y0);
      c.y0 = c.boxes[0].y0;
      c.lines = [].concat(...c.boxes.map(b => b.lines));
      // ετικέτα κέντρου: γραμμή εκτός κουτιών ακριβώς πάνω από τη στήλη
      let lab = null;
      for (const L of outLines) {
        const cx = (L.x0 + L.x1) / 2;
        if (cx > c.x0 && cx < c.x1 && L.y1 <= c.y0 + 2 && c.y0 - L.y1 < 60) { if (!lab || L.y1 > lab.y1) lab = L; }
      }
      c.label = lab; if (lab) lab.isLabel = true;
    }
    return { cols, small, outLines };
  };

  // γραμμές εκτός κουτιών: συσταδοποίηση με βάση την εγγύτητα (ώστε το λογότυπο να μη μπλέκεται)
  E.buildOutside = function (comps) {
    const tall = comps.filter(c => c.y1 - c.y0 >= 7).sort((a, b) => a.x0 - b.x0);
    const lines = [];
    for (const c of tall) {
      let best = null;
      for (const L of lines) {
        const ov = Math.min(L.y1, c.y1) - Math.max(L.y0, c.y0);
        const mh = Math.min(L.y1 - L.y0, c.y1 - c.y0);
        const gap = c.x0 - L.x1;
        if (ov >= 0.6 * mh && gap < 1.6 * (L.y1 - L.y0) && gap > -4) { if (!best || L.x1 > best.x1) best = L; }
      }
      if (best) { best.comps.push(c); best.x1 = Math.max(best.x1, c.x1); best.y0 = Math.min(best.y0, c.y0); best.y1 = Math.max(best.y1, c.y1); }
      else lines.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, comps: [c] });
    }
    const small = comps.filter(c => c.y1 - c.y0 < 7);
    for (const c of small) {
      const cy = (c.y0 + c.y1) / 2;
      for (const L of lines) {
        if (cy >= L.y0 - 2 && cy <= L.y1 + 3 && c.x0 >= L.x0 - 2 && c.x0 <= L.x1 + 12) { L.comps.push(c); L.x1 = Math.max(L.x1, c.x1); break; }
      }
    }
    const out = lines.filter(L => L.comps.length >= 3);
    out.forEach(L => L.comps.sort((a, b) => a.x0 - b.x0));
    out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    return out;
  };


  // ---------------------------------------------------------------- line image
  const H = 36, BASE = 28;           // παράθυρο ύψους 36 γραμμών, η βάση του κειμένου στη γραμμή 28
  E.H = H; E.BASE = BASE;

  function median(a) { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; }
  E.median = median;

  // κλίση γραμμής (Theil–Sen) από τους «πάτους» των ψηλών γραμμάτων
  E.lineSlope = function (L) {
    const t = L.comps.filter(c => c.y1 - c.y0 >= 9);
    if (t.length < 10) return null;
    const sl = [];
    for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
      const dx = t[j].x0 - t[i].x0; if (dx >= 140) sl.push((t[j].y1 - t[i].y1) / dx);
    }
    return sl.length >= 6 ? sl.reduce((a, b) => a + b, 0) / sl.length : null;
  };
  E.pageSlope = function (lines) {
    const s = lines.map(E.lineSlope).filter(v => v !== null);
    return s.length ? median(s) : 0;
  };

  // Εικόνα γραμμής σε «μελάνι» [0..1], ευθυγραμμισμένη στη βάση του κειμένου.
  E.lineImage = function (im, an, L, slope) {
    slope = slope || 0;
    const pad = 4;
    const x0 = Math.max(0, L.x0 - pad), x1 = Math.min(im.w, L.x1 + pad), w = x1 - x0;
    const xm = (L.x0 + L.x1) / 2;
    const tall = L.comps.filter(c => c.y1 - c.y0 >= 9);
    const src = tall.length ? tall : L.comps;
    const base0 = median(src.map(c => c.y1 - slope * ((c.x0 + c.x1) / 2 - xm)));
    const hs = src.map(c => c.y1 - c.y0).sort((a, b) => a - b);
    const capH = hs[hs.length >> 1] || 14;
    const anchors = src
      .filter(c => (c.y1 - c.y0) >= Math.max(9, capH - 3) && (c.y1 - c.y0) <= capH + 3)
      .map(c => ({ cx: (c.x0 + c.x1) / 2, res: c.y1 - (base0 + slope * ((c.x0 + c.x1) / 2 - xm)) }))
      .sort((a, b) => a.cx - b.cx);
    let maxAbsRes = 0;
    for (const a of anchors) if (Math.abs(a.res) > maxAbsRes) maxAbsRes = Math.abs(a.res);
    const useLocal = anchors.length >= 8 && (L.x1 - L.x0) >= 120 && maxAbsRes >= 2.0;

    // φόντο γραμμής (π.χ. γκρι σκίαση τίτλων ενότητας)
    const bgs = [];
    for (let y = L.y0; y < L.y1; y += 2) for (let x = x0; x < x1; x += 3) { const v = im.g[y * im.w + x]; if (v >= an.lv.thr) bgs.push(v); }
    const bg = bgs.length ? median(bgs) : an.lv.paper;
    const span = Math.max(40, bg - an.lv.ink);
    const ink = new Float32Array(w * H);
    const yTop = L.y0 - 3, yBot = L.y1 + 3;
    for (let u = 0; u < w; u++) {
      const x = x0 + u;
      let by = Math.round(base0 + slope * (x - xm));
      if (useLocal) {
        const near = anchors.filter(a => Math.abs(a.cx - x) <= 55);
        const list = near.length >= 2 ? near : anchors.filter(a => Math.abs(a.cx - x) <= 95);
        if (list.length >= 2) {
          by = Math.round(base0 + slope * (x - xm) + median(list.map(a => a.res)));
        }
      }
      for (let r = 0; r < H; r++) {
        const y = by - BASE + r;
        if (y < yTop || y >= yBot || y < 0 || y >= im.h) continue;
        const i = y * im.w + x;
        if (an.kill[i]) continue;
        let v = (bg - im.g[i]) / span;
        if (v < 0.10) continue;
        ink[r * w + u] = v > 1 ? 1 : v;
      }
    }
    const colE = new Float32Array(w + 1);
    for (let u = 0; u < w; u++) { let s = 0; for (let r = 0; r < H; r++) { const v = ink[r * w + u]; s += v * v; } colE[u + 1] = colE[u] + s; }
    let rmin = H, rmax = 0;
    for (let r = 0; r < H; r++) { let any = false; for (let u = 0; u < w; u++) if (ink[r * w + u] > 0.35) { any = true; break; } if (any) { if (r < rmin) rmin = r; if (r > rmax) rmax = r; } }
    return { x0, w, base: base0, slope, xm, ink, colE, rmin, rmax, bg };
  };

  // ---------------------------------------------------------------- templates
  // πρότυπο: {ch, st, w, d:Float32Array(w*H)}  -> προετοιμασία αραιών λιστών
  E.prepTemplate = function (t) {
    const idxU = [], idxR = [], val = [];
    let t2 = 0, rmin = H, rmax = 0;
    for (let r = 0; r < H; r++) for (let u = 0; u < t.w; u++) {
      const v = t.d[r * t.w + u];
      if (v >= 0.06) { idxU.push(u); idxR.push(r); val.push(v); t2 += v * v; if (v > 0.3) { if (r < rmin) rmin = r; if (r > rmax) rmax = r; } }
    }
    t.u = Int16Array.from(idxU); t.r = Int16Array.from(idxR); t.v = Float32Array.from(val); t.t2 = t2; t.rt2 = Math.sqrt(t2);
    t.cn = new Float32Array(t.w);
    for (let k = 0; k < val.length; k++) t.cn[idxU[k]] += val[k] * val[k];
    for (let u = 0; u < t.w; u++) t.cn[u] = Math.sqrt(t.cn[u]); t.rmin = rmin; t.rmax = rmax;
    return t;
  };

  // κόστος τοποθέτησης προτύπου t στη στήλη x με κάθετη μετατόπιση dy
  function place(li, t, x, dy) {
    const w = li.w, ink = li.ink, n = t.v.length, tu = t.u, tr = t.r, tv = t.v;
    let sIT = 0;
    for (let k = 0; k < n; k++) {
      const r = tr[k] + dy;
      if (r < 0 || r >= H) continue;
      sIT += tv[k] * ink[r * w + x + tu[k]];
    }
    const sI2 = li.colE[x + t.w] - li.colE[x];
    let a = sIT / t.t2; if (a < E.P.amin) a = E.P.amin; else if (a > E.P.amax) a = E.P.amax;
    return sI2 - 2 * a * sIT + a * a * t.t2;
  }
  E.place = place;
  function placeBest(li, t, x) {
    let best = Infinity, bdy = 0;
    for (let dy = -1; dy <= 1; dy++) { const c = place(li, t, x, dy); if (c < best) { best = c; bdy = dy; } }
    return [best, bdy];
  }
  E.placeBest = placeBest;

  // Υπόλοιπο μετά το ταίριασμα: μελάνι που το πρότυπο δεν εξηγεί (pos) και μελάνι που το πρότυπο περίμενε αλλά λείπει (neg)
  function residual(li, t, x, dy) {
    const w = li.w, ink = li.ink;
    let sIT = 0;
    for (let k = 0; k < t.v.length; k++) { const r = t.r[k] + dy; if (r >= 0 && r < H) sIT += t.v[k] * ink[r * w + x + t.u[k]]; }
    let a = sIT / t.t2; if (a < E.P.amin) a = E.P.amin; else if (a > E.P.amax) a = E.P.amax;
    let pos = 0, neg = 0;
    for (let r = 0; r < H; r++) {
      const tr = r - dy;
      for (let u = 0; u < t.w; u++) {
        const d = ink[r * w + x + u] - a * ((tr >= 0 && tr < H) ? t.d[tr * t.w + u] : 0);
        if (d > 0.3) pos += d * d; else if (d < -0.3) neg += d * d;
      }
    }
    return [pos, neg];
  }
  E.residual = residual;

  E.P = { lambda: 2.0, p0: 0.5, spaceGap: 5, beam: 6, dyLine: false, coarse: true, coarseBand: 0.25, coarseN: 10, thinW: 7, amin: 0.6, amax: 1.2, lamK: 0.35 };

  // Ελεύθερη αποκωδικοποίηση γραμμής: βρίσκει την ακολουθία προτύπων που «ξαναχτίζει» καλύτερα την εικόνα.
  E.decode = function (li, tpls) {
    const W = li.w, P = E.P;
    const fits = t => t.rmin >= li.rmin - 2 && t.rmax <= li.rmax + 2;
    const cand = tpls.filter(t => !t.rep && fits(t));
    // αντιπρόσωποι κλάσεων (αδρά πρότυπα) με τα μέλη τους
    const reps = [];
    if (P.coarse) {
      const idx = {}; cand.forEach((t, k) => (idx[t.ch + '|' + t.st] = idx[t.ch + '|' + t.st] || []).push(k));
      for (const t of tpls) if (t.rep && idx[t.ch + '|' + t.st]) {
        const key = t.ch + '|' + t.st, mem = idx[key];
        // στενά σημάδια (/ . - Ι 1 κ.λπ.) εξετάζονται πάντα αναλυτικά: ο «μέσος όρος» τους δεν είναι αντιπροσωπευτικός
        if (t.w <= P.thinW || mem.some(k => cand[k].w <= P.thinW)) continue;
        t.members = mem; reps.push(t); delete idx[key];
      }
      // κλάσεις χωρίς αντιπρόσωπο εξετάζονται πάντα
      const orphan = [].concat(...Object.values(idx));
      if (orphan.length) reps.orphans = orphan;
    }
    const repRel = new Float64Array(reps.length), sel = new Int32Array(cand.length);
    // ποινή ανά γράμμα· μικρότερη για πολύ μικρά σημάδια (τελεία, παύλα) ώστε να μη «χάνονται» όταν είναι αχνά
    const lam = Float64Array.from(cand, t => P.lamK ? P.lambda * Math.min(1, P.lamK + t.t2 / 12) : P.lambda);
    const G = new Float64Array(W + 1).fill(Infinity), B = new Float64Array(W + 1).fill(Infinity);
    const gT = new Int32Array(W + 1).fill(-1), gDy = new Int8Array(W + 1), gFrom = new Int8Array(W + 1), gC = new Float32Array(W + 1);
    const bFrom = new Int8Array(W + 1);     // 0: από κενό, 1: από γράμμα
    // κάθετη ρύθμιση γραμμής: ψηφοφορία σε καθαρές αρχές γραμμάτων (στήλη με μελάνι μετά από κενή στήλη)
    let dyA = -1, dyB = 1;
    if (P.dyLine) {
      const votes = [0, 0, 0]; let nv = 0;
      for (let x = 1; x < W - 3 && nv < 16; x++) {
        if (!(li.colE[x + 1] - li.colE[x] >= 0.3 && li.colE[x] - li.colE[x - 1] < 0.03)) continue;
        let br = Infinity, bd = 0;
        for (let k = 0; k < cand.length; k++) {
          const t = cand[k], e = x + t.w; if (e > W) continue;
          if (e < W && li.colE[e + 1] - li.colE[e] > 0.3) continue;
          const den = li.colE[e] - li.colE[x] + t.t2;
          for (let dy = -1; dy <= 1; dy++) { const r = place(li, t, x, dy) / den; if (r < br) { br = r; bd = dy; } }
        }
        if (br < 0.12) { votes[bd + 1]++; nv++; }
      }
      let dyL = 0;
      if (votes[0] > votes[1] && votes[0] >= votes[2]) dyL = -1; else if (votes[2] > votes[1] && votes[2] > votes[0]) dyL = 1;
      dyA = dyB = dyL;
    }
    B[0] = 0;
    let maxW = 0; for (const t of cand) if (t.w > maxW) maxW = t.w;
    const noStart = new Uint8Array(W + 1), byW = [];
    cand.forEach((t, k) => (byW[t.w] = byW[t.w] || []).push(k));
    const colN = new Float32Array(W); for (let u = 0; u < W; u++) colN[u] = Math.sqrt(li.colE[u + 1] - li.colE[u]);
    for (let x = 0; x < W; x++) {
      const colI = li.colE[x + 1] - li.colE[x];
      const here = Math.min(B[x], G[x]);
      if (here === Infinity) continue;
      // κενή στήλη
      if (here + colI < B[x + 1]) { B[x + 1] = here + colI; bFrom[x + 1] = (G[x] < B[x]) ? 1 : 0; }
      if (colI < 0.03 || noStart[x]) continue;   // κανένα γράμμα δεν αρχίζει σε άδεια στήλη
      // κλάδεμα: αν ήδη υπάρχει πολύ καλύτερη διαδρομή που «περνά πάνω» από αυτή τη στήλη, μην ξεκινάς γράμμα εδώ
      let ahead = Infinity;
      for (let e = x + 1, m = Math.min(W, x + maxW); e <= m; e++) if (G[e] < ahead) ahead = G[e];
      if (here > ahead + P.beam) { if (E.STAT) E.STAT.pruned++; continue; }
      if (E.STAT) E.STAT.starts++;
      const fromB = B[x], fromG = G[x] + P.p0;
      const start = Math.min(fromB, fromG), sf = fromG < fromB ? 1 : 0;
      // αδρό πέρασμα: ένα «μέσο» πρότυπο ανά γράμμα· μόνο τα γράμματα που μοιάζουν εξετάζονται αναλυτικά
      let nSel = 0;
      if (reps.length && P.coarse) {
        if (reps.orphans) for (const k of reps.orphans) sel[nSel++] = k;
        let best = Infinity;
        for (let c = 0; c < reps.length; c++) {
          const t = reps[c], e = x + t.w;
          let r = Infinity;
          if (e <= W) {
            const den = li.colE[e] - li.colE[x] + t.t2;
            for (let dy = -1; dy <= 1; dy++) { const v = place(li, t, x, dy) / den; if (v < r) r = v; }
            if (E.STAT) E.STAT.dy += 3;
          }
          repRel[c] = r; if (r < best) best = r;
        }
        // όριο = το Ν-οστό καλύτερο (με μικρό περιθώριο)
        let lim = best + P.coarseBand;
        if (reps.length > P.coarseN) {
          const tmp = Array.from(repRel).sort((a, b) => a - b);
          lim = Math.min(lim, tmp[P.coarseN - 1] + 0.02);
        }
        for (let c = 0; c < reps.length; c++) if (repRel[c] <= lim) { const m = reps[c].members; for (let q = 0; q < m.length; q++) sel[nSel++] = m[q]; }
      } else { for (let k = 0; k < cand.length; k++) sel[nSel++] = k; }
      for (let q = 0; q < nSel; q++) {
        const k = sel[q], t = cand[k], e = x + t.w;
        if (e > W) continue;
        for (let dy = dyA; dy <= dyB; dy++) {
          const c0 = place(li, t, x, dy);
          if (E.STAT) E.STAT.dp++;
          const c = start + c0 + lam[k];
          if (c < G[e]) { G[e] = c; gT[e] = k; gDy[e] = dy; gFrom[e] = sf; gC[e] = c0; }
        }
      }
    }
    // επιστροφή
    const out = [];
    let x = W, st = G[W] < B[W] ? 1 : 0;
    const total = Math.min(G[W], B[W]);
    while (x > 0) {
      if (st === 1) {
        const t = cand[gT[x]];
        out.push({ t, ch: t.ch, st: t.st, x: x - t.w, w: t.w, dy: gDy[x], cost: gC[x] });
        const f = gFrom[x]; x -= t.w; st = f;
      } else { const f = bFrom[x]; x -= 1; st = f; }
    }
    out.reverse();
    // περιθώριο ασφαλείας ανά γράμμα: πόσο χειρότερα ταιριάζει το καλύτερο ΔΙΑΦΟΡΕΤΙΚΟ γράμμα στην ίδια θέση
    for (let gi = 0; gi < out.length; gi++) {
      const gph = out[gi];
      // το εναλλακτικό γράμμα δεν επιτρέπεται να «πατήσει» πάνω στα γειτονικά γράμματα
      const lo = gi ? out[gi - 1].x + out[gi - 1].w : 0, hi = gi + 1 < out.length ? out[gi + 1].x : W;
      let alt = Infinity, altCh = '';
      for (const t of cand) {
        if (t.ch === gph.ch) continue;
        if (Math.abs(t.w - gph.w) > 2) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = gph.x + dx; if (xx < lo || xx + t.w > hi) continue;
          let c = place(li, t, xx, gph.dy);
          if (E.STAT) E.STAT.mg++;
          const a0 = Math.min(xx, gph.x), a1 = Math.max(xx + t.w, gph.x + gph.w);
          const extra = (li.colE[xx] - li.colE[a0]) + (li.colE[a1] - li.colE[xx + t.w]);
          const ref = gph.cost + (li.colE[gph.x] - li.colE[a0]) + (li.colE[a1] - li.colE[gph.x + gph.w]);
          if (c + extra - ref < alt + 6) { c = Math.min(c, place(li, t, xx, gph.dy - 1), place(li, t, xx, gph.dy + 1)); }
          const d = c + extra - ref;
          if (d < alt) { alt = d; altCh = t.ch; }
        }
      }
      gph.margin = alt; gph.alt = altCh;
      gph.e2 = li.colE[gph.x + gph.w] - li.colE[gph.x]; gph.t2 = gph.t.t2; gph.syn = gph.t.syn ? 1 : 0;
      const rs = residual(li, gph.t, gph.x, gph.dy); gph.rp = rs[0]; gph.rn = rs[1];
    }
    return { glyphs: out, cost: total };
  };

  // Υποχρεωτική ευθυγράμμιση με γνωστό κείμενο (μόνο για την εκπαίδευση των προτύπων)
  E.forceAlign = function (li, chars, byChar, wild, slack) {
    const W = li.w, n = chars.length, P = E.P;
    const A = [], bt = [];
    for (let i = 0; i <= n; i++) { A.push(new Float64Array(W + 1).fill(Infinity)); bt.push(new Array(W + 1).fill(null)); }
    A[0][0] = 0;
    for (let i = 0; i <= n; i++) {
      // δέσμη: αγνόησε καταστάσεις πολύ χειρότερες από την αναμενόμενη πρόοδο
      const row = A[i]; let lim = Infinity;
      if (i < n) { for (let x = 0; x < W; x++) { if (row[x] === Infinity) continue; const v = row[x] + 0.9 * (li.colE[W] - li.colE[x]); if (v < lim) lim = v; } lim += slack || 60; }
      for (let x = 0; x < W; x++) {
        const cur = A[i][x]; if (cur === Infinity) continue;
        if (i < n && cur + 0.0 * (li.colE[W] - li.colE[x]) > lim) continue;
        const colI = li.colE[x + 1] - li.colE[x];
        if (cur + colI < A[i][x + 1]) { A[i][x + 1] = cur + colI; bt[i][x + 1] = { blank: true }; }
        if (i === n || colI < 0.03) continue;
        const ts = byChar[chars[i]];
        if (ts && ts.length) {
          for (const t of ts) {
            const e = x + t.w; if (e > W) continue;
            const pb = placeBest(li, t, x);
            const c = cur + pb[0];
            if (c < A[i + 1][e]) { A[i + 1][e] = c; bt[i + 1][e] = { t, x, dy: pb[1], cost: pb[0] }; }
          }
        } else if (wild) {
          const we = wild[chars[i]] || 10;
          const cutL = x > 0 ? li.colE[x] - li.colE[x - 1] : 0;
          for (let ww = Math.max(1, we - 2); ww <= we + 2; ww++) {
            const e = x + ww; if (e > W) break;
            const cutR = e < W ? li.colE[e + 1] - li.colE[e] : 0;
            const c = cur + 0.35 * (li.colE[e] - li.colE[x]) + 3 + 0.8 * (cutL + cutR) + 0.6 * Math.abs(ww - we);
            if (c < A[i + 1][e]) { A[i + 1][e] = c; bt[i + 1][e] = { t: null, x, w: ww, dy: 0, cost: c - cur }; }
          }
        }
      }
    }
    if (A[n][W] === Infinity) return null;
    const out = new Array(n);
    let i = n, x = W;
    while (i > 0 || x > 0) {
      const b = bt[i][x];
      if (!b) return null;
      if (b.blank) { x--; continue; }
      out[i - 1] = { ch: chars[i - 1], x: b.x, w: b.t ? b.t.w : b.w, dy: b.dy, t: b.t, cost: b.cost };
      x = b.x; i--;
    }
    return { glyphs: out, cost: A[n][W] };
  };

  // Ανάγνωση γραμμής. Στις γραμμές πληρώματος δεν υπάρχουν πεζά: αν βγει πεζό, ξαναδιαβάζεται μόνο με κεφαλαία.
  E.readLine = function (li, tpls) {
    let g = E.decode(li, tpls).glyphs;
    const isLow = ch => /[α-ωάέήίόύώ]/.test(ch);
    if (g.some(q => isLow(q.ch))) {
      const nLow = g.filter(q => isLow(q.ch)).length;
      if (nLow <= 3 || nLow < g.length * 0.2) {
        if (!tpls._upper) tpls._upper = tpls.filter(t => !isLow(t.ch));
        g = E.decode(li, tpls._upper).glyphs;
      }
    }
    return g;
  };

  // κείμενο από αποκωδικοποιημένα γράμματα (κενό όπου το διάκενο είναι μεγάλο)
  E.toText = function (glyphs) {
    let s = '';
    for (let i = 0; i < glyphs.length; i++) {
      if (i > 0) { const gap = glyphs[i].x - (glyphs[i - 1].x + glyphs[i - 1].w); if (gap >= E.spaceThr(glyphs[i - 1], glyphs[i])) s += ' '; }
      s += glyphs[i].ch;
    }
    return s;
  };
  E.spaceThr = function (a, b) {
    const s = /[TD]/.test(a.st + b.st) ? 8 : (a.st === 'G' || b.st === 'G' || a.st === 'K' || b.st === 'K') ? 6 : E.P.spaceGap;
    return s;
  };


  // ---------------------------------------------------------------- page preparation
  E.REF_PITCH = 27.8;       // απόσταση γραμμών κειμένου στα 200 dpi (σελίδα αναφοράς)

  // γωνία κλίσης σελίδας (μοίρες) με μεγιστοποίηση της «οξύτητας» του οριζόντιου προφίλ
  E.skewAngle = function (im, thr) {
    const f = 4, w = Math.floor(im.w / f), h = Math.floor(im.h / f);
    const pts = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let on = 0;
      for (let a = 0; a < f && !on; a++) for (let b = 0; b < f; b++) if (im.g[(y * f + a) * im.w + x * f + b] < thr) { on = 1; break; }
      if (on) pts.push(x, y);
    }
    const score = deg => {
      const t = Math.tan(deg * Math.PI / 180), hist = new Float64Array(h + w + 2);
      for (let i = 0; i < pts.length; i += 2) { const yy = Math.round(pts[i + 1] - pts[i] * t + w / 2); if (yy >= 0 && yy < hist.length) hist[yy]++; }
      let s = 0; for (let i = 0; i < hist.length; i++) s += hist[i] * hist[i];
      return s;
    };
    let best = 0, bs = -1;
    for (let d = -4; d <= 4.001; d += 0.25) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    const c = best;
    for (let d = c - 0.25; d <= c + 0.2501; d += 0.05) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    return best;
  };

  E.pitchOf = function (lay) {
    const ps = [];
    for (const c of lay.cols) {
      const bl = c.lines.map(L => median(L.comps.filter(k => k.y1 - k.y0 >= 9).map(k => k.y1)));
      for (let i = 1; i < bl.length; i++) ps.push(bl[i] - bl[i - 1]);
    }
    if (ps.length < 8) return null;
    const m = median(ps), near = ps.filter(p => Math.abs(p - m) <= 0.12 * m);
    return near.reduce((a, b) => a + b, 0) / near.length;
  };

  // Πλήρης προετοιμασία: ίσιωμα, κανονικοποίηση κλίμακας, ανάλυση δομής.
  E.preparePage = function (im, layoutFn) {
    const LAY = layoutFn || E.layout;
    const log = [];
    let lv = E.levels(im);
    const ang = E.skewAngle(im, lv.thr);
    if (Math.abs(ang) >= 0.2) { im = E.rotateSmall(im, -ang); log.push('ίσιωμα ' + ang.toFixed(2) + '°'); }
    let an = E.analyze(im), lay = LAY(im, an);
    const pitch = E.pitchOf(lay);
    let scale = pitch ? pitch / E.REF_PITCH : 1;
    if (pitch && Math.abs(scale - 1) > 0.012 && scale > 0.4 && scale < 4) {
      const s = 1 / scale;
      const r = E.resample(im, 0, 0, im.w, im.h, s);
      r.col = null;
      if (im.col) {
        r.col = new Uint8Array(r.w * r.h);
        for (let y = 0; y < r.h; y++) { const sy = Math.min(im.h - 1, Math.floor(y / s)); for (let x = 0; x < r.w; x++) r.col[y * r.w + x] = im.col[sy * im.w + Math.min(im.w - 1, Math.floor(x / s))]; }
      }
      im = r;
      an = E.analyze(im); lay = LAY(im, an);
      log.push('κλίμακα ×' + s.toFixed(3));
    } else scale = 1;
    let all = [].concat(...lay.cols.map(c => c.lines));
    let slope = E.pageSlope(all);
    // υπολειπόμενη κλίση (π.χ. όταν η σκίαση των τίτλων μπερδεύει την πρώτη εκτίμηση): ίσιωμα με βάση τις γραμμές κειμένου
    let ang2 = 0;
    if (Math.abs(slope) > 0.0026) {
      const a0 = Math.atan(slope) * 180 / Math.PI;
      let best = null;
      for (const a of [a0, -a0]) {
        const im2 = E.rotateSmall(im, a);
        const an2 = E.analyze(im2), lay2 = LAY(im2, an2);
        const all2 = [].concat(...lay2.cols.map(c => c.lines)), s2 = E.pageSlope(all2);
        if (!best || Math.abs(s2) < Math.abs(best.s2)) best = { a, im2, an2, lay2, all2, s2 };
        if (Math.abs(s2) < 0.002) break;
      }
      if (Math.abs(best.s2) < Math.abs(slope) && best.lay2.cols.length >= lay.cols.length) { ang2 = best.a; im = best.im2; an = best.an2; lay = best.lay2; all = best.all2; slope = best.s2; log.push('ίσιωμα ' + ang2.toFixed(2) + '°'); }
    }
    return { im, an, lay, slope, angle: ang + ang2, scale, pitch, log };
  };


  // ---------------------------------------------------------------- text structure
  E.KNOWN = {
    titles: ['Δ/ΝΣΗ ΑΣΤΥΝ. ΑΘΗΝΩΝ', 'Δ/ΝΣΗ ΑΣΤΥΝ. ΠΕΙΡΑΙΑ', 'Δ/ΝΣΗ ΑΣΤΥΝ. ΔΥΤΙΚΗΣ ΑΤΤΙΚΗΣ', 'Δ/ΝΣΗ ΑΣΤΥΝ. ΒΟΡ/ΚΗΣ ΑΤΤΙΚΗΣ', 'Δ/ΝΣΗ ΑΣΤΥΝ. ΝΟΤ/ΚΗΣ ΑΤΤΙΚΗΣ'],
    sections: [
      'ΑΚΙΝΗΤΟ',
      'ΑΚΙΝΗΤΑ',
      'ΕΠΙΘΕΩΡΗΣΗ',
      'ΤΟΜΕΑΣ',
      'ΟΧΗΜΑ ΠΥΡΑΣΦΑΛΕΙΑΣ',
      'ΟΧΗΜΑΤΑ ΠΥΡΑΣΦΑΛΕΙΑΣ',
      'ΠΥΡΑΣΦΑΛΕΙΑ',
      'ΜΕΤΡΑ',
      'ΟΔΗΓΟΣ ΕΠΟΠΤΗ',
      'ΟΔΗΓΟΙ ΕΠΟΠΤΗ',
      'ΟΧΗΜΑΤΑ ΠΡΟΣΑΓΩΓΩΝ',
      'ΟΧΗΜΑ ΠΡΟΣΑΓΩΓΩΝ',
      'ΣΥΝΟΔΕΙΑ',
      'ΣΥΝΟΔΕΙΕΣ',
    ],
    ranks: ['ΑΡΧ/ΚΑΣ', 'ΑΣΤ/ΚΑΣ', 'ΑΝΘ/ΜΟΣ', 'ΥΠΑΡΧ/ΚΑΣ', 'ΕΙΔ.ΦΡ.'],
    centers: ['Α ΚΕΝΤΡΟ', 'Β ΚΕΝΤΡΟ', 'Γ ΚΕΝΤΡΟ', 'Δ ΚΕΝΤΡΟ', 'Ε ΚΕΝΤΡΟ']
  };
  E.lev = function (a, b) {
    a = Array.from(a); b = Array.from(b);
    let d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const p = d.slice(); d[0] = i;
      for (let j = 1; j <= b.length; j++) d[j] = Math.min(p[j] + 1, d[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return d[b.length];
  };
  E.fuzzy = function (s, list, maxD) {
    let best = null, bd = Infinity;
    const k = x => x.replace(/ /g, '');
    for (const c of list) { const d = E.lev(k(s), k(c)); if (d < bd) { bd = d; best = c; } }
    return bd <= maxD ? best : null;
  };

  // λέξεις μιας γραμμής με τις θέσεις τους
  E.tokens = function (glyphs) {
    const out = [];
    let cur = null;
    glyphs.forEach((g, i) => {
      const gap = i ? g.x - (glyphs[i - 1].x + glyphs[i - 1].w) : 0;
      if (!cur || gap >= E.spaceThr(glyphs[i - 1], g)) { cur = { text: '', i0: i, i1: i, x0: g.x, x1: g.x + g.w, gap }; out.push(cur); }
      cur.text += g.ch; cur.i1 = i; cur.x1 = g.x + g.w;
    });
    return out;
  };
  E.LOWM = 1.0; E.HIGHC = 0.16;
  // «αμφίβολο» γράμμα: μικρό περιθώριο από το επόμενο υποψήφιο, κακό ταίριασμα, ή μελάνι που περισσεύει/λείπει
  function weak(g) {
    return !!g.syn || g.margin < E.LOWM || g.cost / (g.e2 + g.t2 + 1e-6) > E.HIGHC ||
      (g.rp !== undefined && (g.rp > E.RESP || g.rn > E.RESN || g.rp + g.rn > E.RESS));
  }
  E.RESP = 4.5; E.RESN = 4.8; E.RESS = 7.0;
  E.weak = weak;

  // Κατάταξη μιας αποκωδικοποιημένης γραμμής
  E.classify = function (glyphs) {
    const text = E.toText(glyphs), toks = E.tokens(glyphs);
    const cnt = {}; let low = 0;
    for (const g of glyphs) { cnt[g.st] = (cnt[g.st] || 0) + 1; if (/[α-ωάέήίόύώ]/.test(g.ch)) low++; }
    const sty = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || 'R';
    // αριθμός μετά την άνω-κάτω τελεία (ό,τι ακολουθεί τον αριθμό είναι θόρυβος σάρωσης)
    const num = (/:\s*(\d+)/.exec(text) || /(\d+)\D*$/.exec(text) || [])[1];
    const r = { text, toks, sty, kind: 'other' };
    if (!glyphs.length) return r;
    const flat = text.replace(/ /g, '');
    const t0 = toks[0].text;
    const isHeadLine = /Ε[.:,']?Α[.:,']?\d{3,6}/.test(flat) || (/^\d{1,2}\)/.test(flat) && flat.length >= 4);
    if (isHeadLine) { r.kind = 'head'; return r; }

    // Έλεγχος ενότητας (π.χ. «ΤΟΜΕΑΣ - Υπάλληλοι : 12», «ΟΔΗΓΟΣ ΕΠΟΠΤΗ - Υπάλληλοι : 4», «ΣΥΝΟΔΕΙΑ - Υπάλληλοι : 4»)
    // ΠΡΙΝ από το crew (ώστε «ΟΔΗΓΟΣ...» / «ΣΥΝΟΔΕΙΑ...» να μη θεωρηθούν «ΟΔ» / «ΣΥ») και ΠΡΙΝ από το φίλτρο θορύβου.
    const dashM = /^(.{3,}?)\s*[-–]\s*([Α-Ωα-ωάέήίόύώ0-9.:()]+)(.*)$/.exec(text);
    const dashPrefixNorm = dashM ? dashM[1].replace(/1/g, 'Ι').replace(/0/g, 'Ο').replace(/:/g, '').replace(/\s+/g, ' ').trim() : '';
    const bestSectionMatch = (rawSec) => {
      if (!rawSec) return null;
      const flatSec = rawSec.replace(/ /g, '');
      let bestS = null, bestD = Infinity;
      for (const s of E.KNOWN.sections) {
        const d = E.lev(flatSec, s.replace(/ /g, ''));
        if (d <= Math.max(2, Math.floor(s.length * 0.35)) && d < bestD) {
          bestD = d; bestS = s;
        }
      }
      return bestS;
    };
    const matchedSection = bestSectionMatch(dashPrefixNorm);
    const looksLikeCountHeader = Boolean(dashM && /^[ΥΤ]/.test(dashM[2]) && /[:;]/.test(text));
    if (matchedSection || looksLikeCountHeader) {
      r.kind = 'section';
      r.num = num;
      r.nameKnown = matchedSection || undefined;
      r.name = matchedSection || dashPrefixNorm || text;
      return r;
    }

    if ((E.crewRole(t0) || (toks.length >= 3 && (E.crewRole(t0 + toks[1].text) || (t0.length <= 4 && E.fuzzy(toks[1].text, E.KNOWN.ranks, 2))))) && sty !== 'B') {
      r.kind = 'crew';
      return r;
    }
    const cleanTitleCand = text.replace(/[']/g, '.').replace(/Ι(?=[Α-Ω])/g, 'Ι');
    if (sty === 'T' || (/Δ[./']*ΝΣΗ/.test(text) && E.fuzzy(cleanTitleCand, E.KNOWN.titles, 7))) { r.kind = 'title'; return r; }
    if (sty === 'K') { r.kind = 'center'; return r; }

    // γραμμή από «βρωμιά» της σάρωσης: σχεδόν κανένα καθαρό γράμμα ή ψηφίο
    const good = glyphs.filter(g => /[Α-Ωα-ωάέήίόύώ0-9]/.test(g.ch) && !weak(g)).length;
    if (good === 0 || (glyphs.length >= 4 && good < 0.4 * glyphs.length)) { r.kind = 'noise'; return r; }
    if (low >= 4 || sty === 'G') {
      if (sty === 'G' || E.lev(t0, 'Γενικό') <= 2) { r.kind = 'general'; r.what = /θμ|αθ|στ/.test(text.replace(/^\S+\s+\S+/, '')) && !/υπ|λλ/.test(text.replace(/^\S+\s+\S+/, '')) ? 'stations' : 'staff'; r.num = num; return r; }
      if (E.lev(t0, 'Σύνολο') <= 2) { const rest = toks.slice(1).map(t => t.text).join(''); r.kind = 'total'; r.what = E.lev(rest.replace(/[:\d]/g, ''), 'σταθμών') < E.lev(rest.replace(/[:\d]/g, ''), 'υπαλλήλων') ? 'stations' : 'staff'; r.num = num; return r; }
      r.kind = 'section'; r.num = num;
      const m = /^(.*?)\s*-\s*\S/.exec(text);
      let name = (m ? m[1] : toks.filter(t => /^[Α-Ω.]+$/.test(t.text)).map(t => t.text).join(' '))
        .replace(/1/g, 'Ι').replace(/0/g, 'Ο').replace(/:/g, '').trim();
      r.nameKnown = bestSectionMatch(name) || undefined;
      r.name = r.nameKnown || name;
      return r;
    }
    return r;
  };

  // «ΟΔ-ΑΡΧ/ΚΑΣ» κ.λπ.: επιστρέφει {role, rank, exact} ή null (ανέχεται 1 λάθος γράμμα στο ΟΔ/ΣΥ)
  // Ρόλοι πληρώματος με τη σειρά που τυπώνονται: οδηγός, συνοδηγός, τρίτος
  E.ROLES = ['ΟΔ', 'ΣΥ', 'ΤΡ'];
  E.crewRole = function (t0) {
    let m = /^(ΟΔ|ΣΥ|ΤΡ)[-–](.*)$/.exec(t0);
    if (m) return { role: m[1], rank: m[2], exact: true };
    m = /^(ΟΔ|ΣΥ|ΤΡ)(.*)$/.exec(t0);                       // χωρίς παύλα: μόνο αν ακολουθεί βαθμός (όχι «ΟΔΗΓΟΣ» ή «ΣΥΝΟΔΕΙΑ»)
    if (m && (!m[2] || /[\/.]/.test(m[2]) || E.fuzzy(m[2], E.KNOWN.ranks, 2))) return { role: m[1], rank: m[2], exact: true };
    m = /^(.{1,4})[-–](.+)$/.exec(t0);
    if (m) {
      const rClean = m[1].replace(/[.:]/g, '');
      const ds = E.ROLES.map(r => E.lev(rClean, r)), best = Math.min(...ds);
      if (best <= 1 && rClean.length <= 3) { const alts = E.ROLES.filter((r, i) => ds[i] === best); return { role: alts[0], rank: m[2], exact: false, alts }; }
    }
    let hit = null;
    const flat = t0.replace(/[-–]/g, '');
    for (const role of E.ROLES) for (const rk of E.KNOWN.ranks) { const d = E.lev(flat, role + rk); if (d <= 2 && (!hit || d < hit.d)) hit = { role, rank: rk, exact: false, d }; }
    if (hit) { const alts = []; for (const role of E.ROLES) if (E.KNOWN.ranks.some(rk => E.lev(flat, role + rk) === hit.d)) alts.push(role); hit.alts = alts; delete hit.d; }
    return hit;
  };

  // Ανάλυση γραμμής πληρώματος: ρόλος-βαθμός, επώνυμο, σύντμηση ονόματος
  E.parseCrew = function (glyphs) {
    const out = { ok: true, extra: '', noisy: false };
    const isL = g => /[Α-ΩΪΫ]/.test(g.ch);
    let toks = E.tokens(glyphs), end = glyphs.length;
    // τυχόν κείμενο πολύ δεξιά (συνέχεια τοποθεσίας στην ίδια σειρά)
    for (let i = 2; i < toks.length; i++) {
      if (toks[i].gap >= 40 && /\.$/.test(toks[i - 1].text)) { out.extra = toks.slice(i).map(t => t.text).join(' '); end = toks[i].i0; toks = toks.slice(0, i); break; }
    }
    // ρόλος-βαθμός: το πρώτο κομμάτι· αν ο θόρυβος το έσπασε ή το κόλλησε με το όνομα, κόβεται στον γνωστό βαθμό
    const first = toks[0].text;
    let cr = E.crewRole(first);
    let ns = toks[0].i1 + 1;
    let rank = cr ? cr.rank : '';
    if (!cr && toks.length > 2) {
      const comb = E.crewRole(first + toks[1].text) || E.crewRole(first + '-' + toks[1].text);
      if (comb) { cr = comb; rank = comb.rank; ns = toks[1].i1 + 1; out.noisy = true; }
      else if (first.length <= 4 && E.fuzzy(toks[1].text, E.KNOWN.ranks, 2)) {
        cr = { role: E.ROLES[0], rank: toks[1].text, exact: false, alts: E.ROLES.slice() };
        rank = toks[1].text; ns = toks[1].i1 + 1; out.noisy = true;
      }
    }
    if (!cr) cr = { role: first, rank: '', exact: false };
    out.role = cr.role; out.roleExact = cr.exact; out.roleAlts = cr.alts || null;
    if (!rank && toks.length > 2) { rank = toks[1].text; ns = toks[1].i1 + 1; }
    let fr = E.fuzzy(rank, E.KNOWN.ranks, 2);
    if (!fr) {
      for (const rk of E.KNOWN.ranks) {
        const n = Array.from(rk).length, head = Array.from(rank).slice(0, n).join('');
        if (Array.from(rank).length > n && E.lev(head, rk) <= 1) { fr = rk; ns = ns - (Array.from(rank).length - n); out.noisy = true; break; }
      }
    }
    out.rank = fr || rank; out.rankKnown = !!fr;
    // περιοχή ονόματος: από ns έως το τελευταίο γράμμα (+ τελεία)
    let e = end - 1;
    while (e >= ns && !isL(glyphs[e])) e--;
    if (e < ns) { out.ok = false; out.surname = ''; out.first = ''; return out; }
    let last = e;
    if (e + 1 < end && glyphs[e + 1].ch === '.') last = e + 1;
    if (last < end - 1) out.noisy = true;                 // σημάδια μετά το τέλος του ονόματος
    // σύντμηση ονόματος: η τελευταία λέξη· αν είναι κολλημένη με το επώνυμο, τα 4 τελευταία γράμματα
    let fs = e;
    while (fs - 1 >= ns && isL(glyphs[fs - 1]) && glyphs[fs].x - (glyphs[fs - 1].x + glyphs[fs - 1].w) < E.spaceThr(glyphs[fs - 1], glyphs[fs])) fs--;
    const nameToks = toks.filter(t => t.i0 >= ns && t.i0 <= last);
    if (e - fs + 1 > 5 || fs === ns) {                    // δεν υπάρχει καθαρό κενό πριν από τη σύντμηση
      if (e - ns + 1 >= 7) { fs = e - 3; out.noisy = true; } else fs = -1;
    }
    if (fs > ns) {
      out.first = glyphs.slice(fs, e + 1).map(g => g.ch).join('') + '.';
      out.firstTok = { i0: fs, i1: e, x0: glyphs[fs].x, x1: glyphs[e].x + glyphs[e].w };
    } else { out.first = ''; fs = last + 1; }
    // επώνυμο: ό,τι μένει, χωρίς ξένα σημάδια στην αρχή/τέλος και χωρίς τελείες/άνω-κάτω τελείες ενδιάμεσα
    let s0 = ns, s1 = Math.min(fs, last + 1) - 1;
    while (s0 <= s1 && !isL(glyphs[s0])) { s0++; out.noisy = true; }
    while (s1 >= s0 && !isL(glyphs[s1])) { s1--; if (glyphs[s1 + 1].ch !== '.' || true) out.noisy = out.noisy || glyphs[s1 + 1].ch !== ' '; }
    if (s1 < s0) { out.ok = false; out.surname = ''; return out; }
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
  E.crewText = c => `${c.role}-${c.rank} ${c.surname}${c.first ? ' ' + c.first : ''}`;

  // Πόσο καλά «χωράει» κάθε υποψήφια λέξη στο κομμάτι της εικόνας μιας λέξης (ίδιο μέτρο με την ανάγνωση)
  E.checkSpan = function (li, tok, ownText, cands, byChar) {
    const P = E.P, key = s => s.replace(/ /g, '');
    const xa = Math.max(0, tok.x0 - 3), xb = Math.min(li.w, tok.x1 + 3), w = xb - xa;
    const sub = { w, ink: new Float32Array(w * H), colE: new Float32Array(w + 1), rmin: li.rmin, rmax: li.rmax };
    for (let r = 0; r < H; r++) for (let u = 0; u < w; u++) sub.ink[r * w + u] = li.ink[r * li.w + xa + u];
    for (let u = 0; u < w; u++) sub.colE[u + 1] = sub.colE[u] + (li.colE[xa + u + 1] - li.colE[xa + u]);
    const total = al => { let s = al.cost; const g = al.glyphs; for (let i = 0; i < g.length; i++) { s += P.lamK ? P.lambda * Math.min(1, P.lamK + g[i].t.t2 / 12) : P.lambda; if (i && g[i].x === g[i - 1].x + g[i - 1].w) s += P.p0; } return s; };
    const fa = name => { const chars = Array.from(key(name)); if (chars.some(c => !byChar[c])) return Infinity; const al = E.forceAlign(sub, chars, byChar, null); return al ? total(al) : Infinity; };
    const own = fa(ownText);
    let best = null, bestCost = Infinity;
    for (const n of cands) { const c = fa(n); if (c < bestCost) { bestCost = c; best = n; } }
    return { own, best, bestCost };
  };
  E.byCharR = function (tpls) { const m = {}; for (const t of tpls) if (!t.rep && t.st === 'R') (m[t.ch] = m[t.ch] || []).push(t); return m; };

  // Καθαρισμός της πρώτης γραμμής περιπολικού: «Ν) διακριτικό Ε.Α.12345 περιοχή» χωρίς σημάδια θορύβου
  E.cleanHead = function (toks, seq) {
    let t = toks.slice(), noisy = false;
    const P = /^[.\-:,')]+$/;
    const numOk = /^\d{1,2}\)$/.test(t[0]);
    if (!numOk) { if (/^[\d).:]+$|^[-–]?\d{1,2}[).:,Ι]*$|^.{1,2}\)$/.test(t[0])) t.shift(); t.unshift(seq + ')'); }
    let k = t.findIndex(x => /^Ε[.:,']?Α[.:,']?\d/.test(x));
    if (k < 0) {
      k = t.findIndex((x, i) => /^Ε[.:,']?Α[.:,']?$/.test(x) && /^\d{3,6}/.test(t[i + 1] || ''));
      if (k >= 0) { t[k] = t[k] + t[k + 1]; t.splice(k + 1, 1); }
    }
    let eaOk = false;
    if (k >= 0) {
      const m = /^Ε[.:,']?Α[.:,']?(\d+)(.*)$/.exec(t[k]);
      let digits = m[1], rest = m[2];
      if (digits.length > 5) { rest = digits.slice(5) + rest; digits = digits.slice(0, 5); }
      eaOk = digits.length === 5;
      if (t[k] !== 'Ε.Α.' + digits) noisy = true;
      t[k] = 'Ε.Α.' + digits;
      // διακριτικό: ανάμεσα στην αρίθμηση και το Ε.Α. δεν υπάρχουν σκέτα σημεία στίξης
      const cs = t.slice(1, k).filter(x => { if (P.test(x)) { noisy = true; return false; } return true; });
      let loc = t.slice(k + 1);
      if (rest && /[Α-Ω0-9(]{2,}/.test(rest)) loc.unshift(rest.replace(/^[^Α-Ω0-9(]+/, ''));
      while (loc.length && /^[.\-:,')\/]+$/.test(loc[0])) { loc.shift(); noisy = true; }
      if (loc.length && /^[.\-:,'\/]+/.test(loc[0])) { loc[0] = loc[0].replace(/^[.\-:,'\/]+/, ''); noisy = true; }
      while (loc.length && /^[.:,'][-.:,']*$|^[-.:,']{2,}$/.test(loc[loc.length - 1])) { loc.pop(); noisy = true; }
      t = [t[0]].concat(cs, [t[k]], loc);
    }
    return { text: t.join(' '), numOk, eaOk, noisy, num: parseInt(t[0], 10) };
  };

  // Έλεγχος επωνύμου με τη βάση ονομάτων: αν κάποιο όνομα της βάσης «χωράει» στην εικόνα το ίδιο καλά, προτιμάται.
  E.checkName = function (li, glyphs, crew, roster, byChar) {
    const P = E.P, res = { status: 'new', surname: crew.surname };
    const sg = glyphs.slice(crew.sTok.i0, crew.sTok.i1 + 1);
    res.weak = sg.filter(weak).length;
    const key = s => s.replace(/ /g, '');
    if (roster.has(crew.surname)) res.status = 'known';
    // θόρυβος κολλημένος στην αρχή ή στο τέλος του επωνύμου: αν χωρίς αυτόν είναι όνομα της βάσης, αυτό είναι
    if (!roster.has(crew.surname)) {
      const s = key(crew.surname);
      let hit = null;
      for (const n of roster) { const k = key(n); if (k.length >= 4 && s.length - k.length >= 1 && s.length - k.length <= 2 && (s.startsWith(k) || s.endsWith(k)) && (!hit || k.length > key(hit).length)) hit = n; }
      if (hit) {
        const k = key(hit), tail = s.startsWith(k) ? sg.slice(Array.from(k).length) : sg.slice(0, sg.length - Array.from(k).length);
        if (crew.noisy || tail.every(weak)) { res.status = 'fixed'; res.read = crew.surname; res.surname = hit; res.near = hit; res.own = 0; res.nearCost = 0; return res; }
      }
    }
    // υποψήφια από τη βάση με μικρή απόσταση
    const cands = [];
    for (const n of roster) { if (n === crew.surname) continue; const d = E.lev(key(n), key(crew.surname)); if (d <= Math.max(2, Math.floor(key(n).length / 4))) cands.push([n, d]); }
    if (!cands.length) return res;
    const chk = E.checkSpan(li, crew.sTok, crew.surname, cands.map(c => c[0]), byChar);
    const own = chk.own, best = chk.best, bc = chk.bestCost;
    res.near = best; res.own = own; res.nearCost = bc;
    const known = roster.has(crew.surname);
    // όνομα βάσης που ταιριάζει σχεδόν εξίσου καλά με την εικόνα
    if (!known && bc <= own + P.nameTol) { res.status = 'fixed'; res.read = crew.surname; res.surname = best; }
    else if (!known) res.status = 'new';
    else if (bc <= own + 1.0) res.status = 'known-weak';      // δύο ονόματα της βάσης σχεδόν ισοδύναμα στην εικόνα
    return res;
  };
  E.P.nameTol = 4.0;

  // Δομή σελίδας από τις αποκωδικοποιημένες γραμμές. lines: [{col, line, glyphs, li}] με τη σειρά ανάγνωσης.
  E.buildDoc = function (pg, decoded, roster, tpls) {
    const byChar = E.byCharR(tpls);
    const doc = { centers: [], warnings: [], date: null, general: {}, names: [], noiseLines: 0 };
    const warn = (msg, ref) => doc.warnings.push({ msg, ref });
    // επικεφαλίδα: ημερομηνία, ωράριο
    for (const d of decoded.filter(d => d.where === 'head')) {
      const t = E.toText(d.glyphs).replace(/ /g, '');
      const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
      if (m && !doc.date) doc.date = { d: +m[1], m: +m[2], y: +m[3], ref: d };
      const h = /(\d{1,2}:\d{2})-(\d{1,2}:\d{2})/.exec(t);
      if (h) doc.hours = h[0];
      const sh = /-([Α-Ω])ΑΛΛΑΓΗ/.exec(t); if (sh) doc.shift = sh[1];
    }
    for (const d of decoded.filter(d => d.where === 'general')) {
      const c = E.classify(d.glyphs);
      const n = (/(\d+)\s*$/.exec(c.text) || [])[1];
      const what = /θμ/.test(c.text) || E.lev(c.text.replace(/[^α-ωάέήίόύώ]/g, '').slice(-7), 'σταθμών') <= 3 ? 'stations' : 'staff';
      if (n) doc.general[what] = +n; doc.general[what + 'Ref'] = d;
    }
    let sumStaff = 0, sumSt = 0;
    pg.lay.cols.forEach((col, ci) => {
      const cen = { label: '', items: [], labelRef: null };
      const lab = decoded.find(d => d.where === 'label' && d.col === ci);
      if (lab) { const t = E.toText(lab.glyphs); cen.label = E.fuzzy(t, E.KNOWN.centers, 1) || t; cen.labelRef = lab; }
      let entry = null, section = null, staff = 0, stations = 0, tot = null;
      const closeSection = () => { if (section && section.count !== undefined && section.count !== section.crew) warn(`${cen.label}: στην ενότητα «${section.name}» το έντυπο γράφει ${section.count} υπαλλήλους, μετρήθηκαν ${section.crew}.`, section.ref); };
      for (const d of decoded.filter(d => d.where === 'col' && d.col === ci)) {
        const c = E.classify(d.glyphs);
        d.kind = c.kind;
        if (c.kind === 'noise') { doc.noiseLines++; continue; }
        if (c.kind === 'title') { closeSection(); section = null; entry = null; cen.items.push({ type: 'title', text: E.fuzzy(c.text, E.KNOWN.titles, 4) || c.text, known: !!E.fuzzy(c.text, E.KNOWN.titles, 4), refs: [d] }); }
        else if (c.kind === 'section') {
          closeSection(); entry = null;
          section = { type: 'section', name: c.name, nameKnown: !!c.nameKnown, count: c.num !== undefined ? +c.num : undefined, crew: 0, entries: 0, ref: d, refs: [d] };
          cen.items.push(section);
        } else if (c.kind === 'head') {
          const seq = (section ? section.entries : 0) + 1;
          const h = E.cleanHead(c.toks.map(t => t.text), seq);
          if (h.numOk && h.num !== seq) warn(`${cen.label}: η αρίθμηση «${h.num})» δεν είναι η αναμενόμενη (${seq}).`, d);
          entry = { type: 'entry', head: h.text, crew: [], refs: [d], numRead: h.numOk, noisy: h.noisy };
          if (!h.eaOk) entry.checkHead = true;
          if (section) section.entries++; stations++;
          cen.items.push(entry);
        } else if (c.kind === 'crew' && entry) {
          const cr = E.parseCrew(d.glyphs);
          cr.ref = d;
          // ρόλος που δεν διαβάστηκε καθαρά και ταιριάζει εξίσου με δύο: αποφασίζει η θέση της γραμμής (1η ΟΔ, 2η ΣΥ, 3η ΤΡ)
          if (!cr.roleExact && cr.roleAlts && cr.roleAlts.length > 1) { const exp = E.ROLES[entry.crew.length]; if (cr.roleAlts.includes(exp)) cr.role = exp; }
          if (cr.sTok) Object.assign(cr, { name: E.checkName(d.li, d.glyphs, cr, roster, byChar) });
          else cr.name = { status: 'new', surname: cr.surname, weak: 1 };
          cr.read = cr.surname; cr.surname = cr.name.surname;
          cr.firstWeak = cr.firstTok ? d.glyphs.slice(cr.firstTok.i0, cr.firstTok.i1 + 1).filter(weak).length : 0;
          if (!entry.crew.length && /\s[-–]$/.test(entry.head)) { entry.head = entry.head.replace(/\s+[-–]$/, ''); entry.noisy = true; }   // μόνη παύλα στο τέλος = θόρυβος
          if (cr.extra) entry.head += (/-$/.test(entry.head) ? '' : ' ') + cr.extra;
          entry.crew.push(cr); entry.refs.push(d);
          if (section) section.crew++; staff++;
          doc.names.push(cr);
        } else if (c.kind === 'total') {
          closeSection(); section = null; entry = null;
          if (!tot) { tot = { type: 'totals', refs: [] }; cen.items.push(tot); }
          tot[c.what] = c.num !== undefined ? +c.num : undefined; tot.refs.push(d);
        } else if (entry && !entry.crew.length) {       // συνέχεια τοποθεσίας
          const t = c.toks.map(q => q.text);
          while (t.length && /^[.\-:,']+$/.test(t[0])) { t.shift(); entry.noisy = true; }
          while (t.length && /^[.:,'][-.:,']*$|^[-.:,']{2,}$/.test(t[t.length - 1])) { t.pop(); entry.noisy = true; }
          if (t.length) { entry.head += (/-$/.test(entry.head) ? '' : ' ') + t.join(' '); entry.refs.push(d); }
        } else {
          cen.items.push({ type: 'text', text: c.text, refs: [d] });
          warn(`${cen.label}: γραμμή που δεν αναγνωρίστηκε ως προς το είδος της: «${c.text}».`, d);
        }
      }
      closeSection();
      cen.staff = staff; cen.stations = stations;
      if (tot) {
        if (tot.staff !== staff) warn(`${cen.label}: «Σύνολο υπαλλήλων» στο έντυπο ${tot.staff === undefined ? '(δεν διαβάστηκε)' : tot.staff}, μετρήθηκαν ${staff}.`, tot.refs[0]);
        if (tot.stations !== stations) warn(`${cen.label}: «Σύνολο σταθμών» στο έντυπο ${tot.stations === undefined ? '(δεν διαβάστηκε)' : tot.stations}, μετρήθηκαν ${stations}.`, tot.refs[tot.refs.length - 1]);
        if (tot.staff === undefined) { tot.staff = staff; tot.computed = true; }
        if (tot.stations === undefined) { tot.stations = stations; tot.computed = true; }
      }
      sumStaff += staff; sumSt += stations;
      doc.centers.push(cen);
    });
    doc.staff = sumStaff; doc.stations = sumSt;
    if (doc.general.staff !== undefined && doc.general.staff !== sumStaff) warn(`«Γενικό σύνολο υπαλλήλων» στο έντυπο ${doc.general.staff}, μετρήθηκαν ${sumStaff}.`, doc.general.staffRef);
    if (doc.general.stations !== undefined && doc.general.stations !== sumSt) warn(`«Γενικό σύνολο σταθμών» στο έντυπο ${doc.general.stations}, μετρήθηκαν ${sumSt}.`, doc.general.stationsRef);
    if (doc.general.staff === undefined) { doc.general.staff = sumStaff; doc.general.computed = true; }
    if (doc.general.stations === undefined) { doc.general.stations = sumSt; doc.general.computed = true; }
    return doc;
  };

  // κείμενο κελιού για κάθε στοιχείο (όπως στο υπόδειγμα Excel)
  E.itemText = function (it) {
    if (it.type === 'title' || it.type === 'text') return it.text;
    if (it.type === 'section') return `${it.name} - Υπάλληλοι : ${it.count !== undefined ? it.count : it.crew}`;
    if (it.type === 'entry') return [it.head].concat(it.crew.map(E.crewText)).join('\n');
    if (it.type === 'totals') return `Σύνολο υπαλλήλων : ${it.staff}\nΣύνολο σταθμών : ${it.stations}`;
    return '';
  };

  // γραμμές προς αποκωδικοποίηση, με τη σειρά ανάγνωσης
  E.jobs = function (pg) {
    const jobs = [];
    const add = (L, where, col) => jobs.push({ line: L, where, col, li: E.lineImage(pg.im, pg.an, L, pg.slope) });
    for (const L of pg.lay.outLines) if (!L.isLabel) add(L, 'head', -1);
    for (const b of pg.lay.small) for (const L of b.lines) add(L, 'general', -1);
    pg.lay.cols.forEach((c, ci) => { if (c.label) add(c.label, 'label', ci); for (const L of c.lines) add(L, 'col', ci); });
    return jobs;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E; else root.OCR = E;
})(typeof self !== 'undefined' ? self : this);
