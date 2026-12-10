/* Ανάγνωση σελίδας του εντύπου «κατάσταση προσωπικού»: προσανατολισμός, κατηγορίες, ονόματα, ημερομηνία.
   Κοινό για browser και Node (δοκιμές). */
(function (root) {
  'use strict';
  const E = root.OCR || require('./engine.js');
  const F = root.FORM || require('./form.js');
  const R = {};
  R.TARGETS = ['ΗΜΕΡΗΣΙΑ ΑΝΑΠΑΥΣΗ', 'ΑΔΕΙΑ ΚΑΝΟΝΙΚΗ', 'ΑΔΕΙΑ ΒΡΑΧΕΙΑ', 'ΔΙΚΑΣΤΗΡΙΟ ΜΑΡΤΥΡΑΣ'];
  const noDia = s => String(s || '').replace(/Ϊ/g, 'Ι').replace(/Ϋ/g, 'Υ');

  // πόσο «μοιάζει» με το έντυπο μια εκδοχή της σελίδας (για τον προσανατολισμό)
  R.quickScore = function (pg, tplR) {
    if (!pg.lay.cols.length) return 0;
    const st = F.structure(pg);
    const lines = [].concat(...st.map(c => c.items.filter(i => i.type === 'entry'))).slice(0, 6);
    if (lines.length < 3) return 0;
    let ok = 0;
    for (const it of lines) { const gl = E.readLine(E.lineImage(pg.im, pg.an, it.line, pg.slope), tplR); const p = F.parseEntry(gl); if (p.rankKnown) ok++; }
    return ok / lines.length;
  };
  // σελίδα -> { pg, st } στη σωστή όψη
  R.orient = async function (raw, hint, tplR, yieldFn) {
    const order = raw.w > raw.h ? [0, 2, 1, 3] : [1, 3, 0, 2];
    if (hint !== null && hint !== undefined) { const i = order.indexOf(hint); if (i > 0) { order.splice(i, 1); order.unshift(hint); } }
    let best = null;
    for (const k of order) {
      let pg, sc = 0;
      try { pg = F.preparePage(E.rot90(raw, k)); sc = R.quickScore(pg, tplR); } catch (e) { continue; }
      if (!best || sc > best.sc) best = { pg, sc, k };
      if (sc >= 0.8) break;
      if (yieldFn) await yieldFn();
    }
    return best;
  };

  // Κατηγορίες με τη σειρά ανάγνωσης· η συνέχεια μιας κατηγορίας στην επόμενη στήλη (ίδιος τίτλος) ενώνεται
  // τίτλοι με τη σειρά ανάγνωσης (για παράλληλη αναγνώριση: R.categories(..., pre) με pre[i] = { bits, ranked })
  R.titleItems = st => [].concat(...st.map(c => c.items.filter(it => it.type === 'title')));
  R.categories = function (pg, st, exemplars, pre) {
    const cats = []; let cur = null, ti = 0;
    st.forEach((c, ci) => {
      c.items.forEach((it, k) => {
        if (it.type === 'title') {
          const p = pre && pre[ti++];
          const bits = p ? p.bits : F.titleBits(pg, it.band);
          const ranked = p ? p.ranked : F.rankTitles(F.sigFromBits(bits), exemplars);
          const dec = F.decideTitle(ranked, R.TARGETS);
          const name = dec.t;
          // συνέχεια: πρώτος τίτλος στήλης ίδιος με την τελευταία κατηγορία της προηγούμενης
          if (k === 0 && ci > 0 && cur && name && cur.name === name) { cur.bands.push({ band: it.band, col: ci, bits, dec }); return; }
          cur = { name, sure: dec.sure, dec, bands: [{ band: it.band, col: ci, bits, dec }], entries: [] };
          cats.push(cur);
        } else {
          if (!cur) { cur = { name: null, sure: false, dec: { t: null, sure: false }, bands: [], entries: [], noTitle: true }; cats.push(cur); }
          cur.entries.push({ line: it.line, col: ci });
        }
      });
    });
    // αν ένα κομμάτι συνέχειας είναι αβέβαιο αλλά ο ίδιος τίτλος είναι βέβαιος αλλού, μένει ως έχει (φαίνεται για έλεγχο)
    for (const c of cats) c.sure = c.bands.length > 0 && c.bands.every(b => b.dec.sure) && !!c.name;
    return cats;
  };

  // Ανάλυση γραμμής ονόματος + έλεγχος με τη λίστα (roster: Set επωνύμων), διόρθωση σύντμησης ονόματος
  R.entry = function (li, glyphs, roster, byCharR, firstsKnown) {
    const p = F.parseEntry(glyphs);
    // «ΓΕ ΩΡ.»: σύντμηση σπασμένη στα δύο
    if (p.ok && p.first && firstsKnown) {
      const parts = p.surname.split(' ');
      const joined = parts.length > 1 ? parts[parts.length - 1] + p.first.replace(/\.$/, '') : '';
      if (joined && firstsKnown.has(joined) && !firstsKnown.has(p.first.replace(/\.$/, ''))) {
        const keep = parts.slice(0, -1).join(' '), n = Array.from(keep.replace(/ /g, '')).length;
        p.first = joined + '.'; p.surname = keep;
        let cnt = 0, i1 = p.sTok.i0; for (let i = p.sTok.i0; i <= p.sTok.i1; i++) { if (/[Α-ΩΪΫ]/.test(glyphs[i].ch)) { cnt++; if (cnt === n) { i1 = i; break; } } }
        p.sTok = { i0: p.sTok.i0, i1, x0: glyphs[p.sTok.i0].x, x1: glyphs[i1].x + glyphs[i1].w };
        p.firstTok = null;
      }
      // «ΕΠΑΜΓ.»: ένα γράμμα παραπάνω στο τέλος
      const f = p.first.replace(/\.$/, '');
      if (!firstsKnown.has(f) && f.length === 5 && firstsKnown.has(f.slice(0, 4))) { p.first = f.slice(0, 4) + '.'; p.noisy = true; }
    }
    const res = { parse: p, status: 'new', surname: p.surname, first: p.first };
    if (!p.ok || !p.sTok) { res.status = 'bad'; return res; }
    const nm = E.checkName(li, glyphs, { surname: noDia(p.surname), sTok: p.sTok, noisy: p.noisy }, roster, byCharR);
    res.status = nm.status; res.surname = nm.surname; res.read = nm.read; res.near = nm.near; res.weak = nm.weak;
    return res;
  };

  R.dateOf = function (pg, tplD, digitT) {
    try { const r = F.readDate(pg, tplD, digitT); return r && r.d ? r : null; } catch (e) { return null; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = R; else root.READER = R;
})(typeof self !== 'undefined' ? self : this);
