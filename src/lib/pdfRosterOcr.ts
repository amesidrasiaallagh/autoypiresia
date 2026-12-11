import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ParsedRoster, RosterAssignment, RosterPartner, SheetColleague } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface OcrProgress {
  phase: string;
  pageIndex: number;
  totalPages: number;
  doneJobs: number;
  totalJobs: number;
  elapsedSeconds: number;
}

interface RawPageImage {
  data: ImageData;
  hint: number | null;
}

interface OcrTemplate {
  ch: string;
  st: string;
  w: number;
  n: number;
  rep?: boolean;
  syn?: boolean;
  d: Float32Array;
  t2?: number;
  idx?: number;
}

interface DigitTemplate {
  ch: string;
  aspect: number;
  d: Float32Array;
}

interface DigitData {
  TW: number;
  TH: number;
  t: DigitTemplate[];
}

interface TitleExemplar {
  t: string;
  sig: unknown;
}

interface LoadedOcrAssets {
  E: any;
  F: any;
  R: any;
  engineCode: string;
  formCode: string;
  tplText: string;
  tplAll: OcrTemplate[];
  tplR: OcrTemplate[];
  tplD: OcrTemplate[];
  tplB: OcrTemplate[];
  byCharR: Record<string, OcrTemplate[]>;
  digitT: DigitData;
  titlesRawJson: string;
  exemplars: TitleExemplar[];
  firstsSeed: Record<string, string[]>;
  firstsKnownSeed: string[];
}

let cachedAssetsPromise: Promise<LoadedOcrAssets> | null = null;

function decodeBase64Bytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function normalizeGreekName(input: string): string {
  return String(input || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[^A-ZΑ-ΩΪΫ.\- ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function surnameKey(input: string): string {
  return normalizeGreekName(input).replace(/Ϊ/g, 'Ι').replace(/Ϋ/g, 'Υ');
}

function normalizeFirstAbbrev(input: string): string {
  let v = normalizeGreekName(input).replace(/ /g, '');
  if (v && !/\.$/.test(v)) v += '.';
  return /^[Α-ΩΪΫ]{2,6}\.$/.test(v) ? v : '';
}

function inferDutyType(category: string): 'patrol' | 'office' | 'detail' | 'leave' {
  const norm = surnameKey(category);
  if (
    norm.includes('ΑΔΕΙΑ') ||
    norm.includes('ΑΝΑΠΑΥΣ') ||
    norm.includes('ΕΛΕΥΘ') ||
    norm.includes('ΑΣΘΕΝ') ||
    norm.includes('ΔΙΑΘΕΣΙΜ')
  ) {
    return 'leave';
  }
  if (
    norm.includes('ΤΟΜΕΑ') ||
    norm.includes('ΠΕΡΙΠΟΛΙΚ') ||
    norm.includes('ΑΚΙΝΗΤ') ||
    norm.includes('ΟΔΗΓ') ||
    norm.includes('ΠΡΟΣΑΓΩΓ') ||
    norm.includes('ΣΥΝΟΔΕΙ') ||
    norm.includes('ΠΥΡΑΣΦΑΛ') ||
    norm.includes('ΕΠΙΘΕΩΡΗΣ') ||
    norm.includes('ΜΕΤΡΑ') ||
    (norm.includes('ΕΠΟΠΤ') && !norm.includes('ΤΗΛΕΦΩΝ'))
  ) {
    return 'patrol';
  }
  if (
    norm.includes('ΑΠΟΣΠΑΣ') ||
    norm.includes('ΔΙΑΘΕΣ') ||
    norm.includes('ΔΙΚΑΣΤ') ||
    norm.includes('ΜΕΤΑΚΙΝ') ||
    norm.includes('ΔΙΑΓΡΑΦ') ||
    norm.includes('ΣΕΜΙΝΑΡ') ||
    norm.includes('ΕΚΠΑΙΔ') ||
    norm.includes('ΕΞΕΤΑΣ')
  ) {
    return 'detail';
  }
  if (
    norm.includes('ΓΡΑΜΜΑΤ') ||
    norm.includes('ΠΡΟΙΣΤ') ||
    norm.includes('ΦΥΛΑΞ') ||
    norm.includes('ΓΡΑΦ') ||
    norm.includes('ΑΞΙΩΜΑΤ') ||
    norm.includes('ΤΗΛΕΦΩΝ') ||
    norm.includes('ΕΚΦΩΝ') ||
    norm.includes('ΧΕΙΡ') ||
    norm.includes('ΕΠΟΠΤΗΣ') ||
    norm.includes('ΚΥΛΙΚ')
  ) {
    return 'office';
  }
  return 'office';
}

function evalGlobalScript(code: string) {
  (0, eval)(code);
}

async function loadOcrAssets(): Promise<LoadedOcrAssets> {
  if (cachedAssetsPromise) return cachedAssetsPromise;

  cachedAssetsPromise = (async () => {
    const ocrBase = `${import.meta.env.BASE_URL}ocr/`;
    const [
      engineCode,
      formCode,
      readerCode,
      tplText,
      digitText,
      titlesRawJson,
      firstsSeedText,
      firstsKnownText,
    ] = await Promise.all([
      fetch(`${ocrBase}engine.js`).then((r) => {
        if (!r.ok) throw new Error('Αποτυχία φόρτωσης μηχανής OCR.');
        return r.text();
      }),
      fetch(`${ocrBase}form.js`).then((r) => {
        if (!r.ok) throw new Error('Αποτυχία φόρτωσης προτύπων εντύπου.');
        return r.text();
      }),
      fetch(`${ocrBase}reader.js`).then((r) => {
        if (!r.ok) throw new Error('Αποτυχία φόρτωσης αναγνώστη εντύπου.');
        return r.text();
      }),
      fetch(`${ocrBase}tpl-data.json`).then((r) => {
        if (!r.ok) throw new Error('Αποτυχία φόρτωσης γραμματοσειράς OCR.');
        return r.text();
      }),
      fetch(`${ocrBase}digit-data.json`).then((r) => {
        if (!r.ok) throw new Error('Αποτυχία φόρτωσης ψηφίων OCR.');
        return r.text();
      }),
      fetch(`${ocrBase}titles-data.json`).then((r) => {
        if (!r.ok) throw new Error('Αποτυχία φόρτωσης τίτλων εντύπου.');
        return r.text();
      }),
      fetch(`${ocrBase}firsts-seed.json`).then((r) => (r.ok ? r.text() : '{}')),
      fetch(`${ocrBase}firsts-known.json`).then((r) => (r.ok ? r.text() : '[]')),
    ]);

    const win = window as unknown as Record<string, any>;
    if (!win.OCR) evalGlobalScript(engineCode);
    if (!win.FORM) evalGlobalScript(formCode);
    if (!win.READER) evalGlobalScript(readerCode);

    const E = win.OCR;
    const F = win.FORM;
    const R = win.READER;

    const rawTpls = JSON.parse(tplText) as Array<{
      ch: string;
      st: string;
      w: number;
      n: number;
      rep?: boolean;
      syn?: boolean;
      d: string;
    }>;

    const tplAll: OcrTemplate[] = rawTpls.map((t, idx) => {
      const a = decodeBase64Bytes(t.d);
      const d = new Float32Array(a.length);
      for (let i = 0; i < a.length; i++) d[i] = a[i] / 255;
      const prepped = E.prepTemplate({
        ch: t.ch,
        st: t.st,
        w: t.w,
        n: t.n,
        rep: t.rep,
        syn: t.syn,
        d,
      }) as OcrTemplate;
      prepped.idx = idx;
      return prepped;
    });

    const tplR = tplAll.filter((t) => t.st === 'R');
    tplR.forEach((t, i) => {
      t.idx = i;
    });
    const tplD = tplAll.filter((t) => t.st === 'D');
    const tplB = tplAll.filter((t) => t.st === 'B');
    const byCharR = E.byCharR(tplR);

    const rawDigits = JSON.parse(digitText) as {
      TW: number;
      TH: number;
      t: Array<{ ch: string; aspect: number; d: string }>;
    };
    const digitT: DigitData = {
      TW: rawDigits.TW,
      TH: rawDigits.TH,
      t: rawDigits.t.map((t) => {
        const a = decodeBase64Bytes(t.d);
        const d = new Float32Array(a.length);
        for (let i = 0; i < a.length; i++) d[i] = a[i] / 255;
        return { ch: t.ch, aspect: t.aspect, d };
      }),
    };

    const NB = F.SIG_W * F.SIG_H;
    const unpackBits = (s: string) => {
      const pk = decodeBase64Bytes(s);
      const bits = new Uint8Array(NB);
      for (let i = 0; i < NB; i++) {
        bits[i] = (pk[i >> 3] >> (i & 7)) & 1;
      }
      return bits;
    };

    const rawTitles = JSON.parse(titlesRawJson) as Array<{ t: string; b: string }>;
    const exemplars: TitleExemplar[] = rawTitles.map((e) => ({
      t: e.t,
      sig: F.sigFromBits(unpackBits(e.b)),
    }));

    const firstsSeed = JSON.parse(firstsSeedText) as Record<string, string[]>;
    const firstsKnownSeed = JSON.parse(firstsKnownText) as string[];

    return {
      E,
      F,
      R,
      engineCode,
      formCode,
      tplText,
      tplAll,
      tplR,
      tplD,
      tplB,
      byCharR,
      digitT,
      titlesRawJson,
      exemplars,
      firstsSeed,
      firstsKnownSeed,
    };
  })().catch((err) => {
    cachedAssetsPromise = null;
    throw err;
  });

  return cachedAssetsPromise;
}

function imageDataFromBitmap(bmp: HTMLImageElement): ImageData {
  const c = document.createElement('canvas');
  c.width = bmp.width || bmp.naturalWidth;
  c.height = bmp.height || bmp.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Αδυναμία αρχικοποίησης καμβά.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height);
}

function blobToImageData(blob: Blob): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        resolve(imageDataFromBitmap(img));
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Αποτυχία ανάγνωσης εικόνας σελίδας.'));
    };
    img.src = url;
  });
}

function extractJpegs(bytes: Uint8Array) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CH)));
  }

  const out: Array<{ bytes: Uint8Array; w: number; h: number }> = [];
  let pos = 0;
  while (true) {
    const k = s.indexOf('/DCTDecode', pos);
    if (k < 0) break;
    pos = k + 10;
    const objStart = s.lastIndexOf(' obj', k);
    const st = s.indexOf('stream', k);
    if (objStart < 0 || st < 0) continue;
    const dict = s.slice(objStart, st);
    if (!/\/Subtype\s*\/Image/.test(dict)) continue;
    const wm = /\/Width\s+(\d+)/.exec(dict);
    const hm = /\/Height\s+(\d+)/.exec(dict);
    let a = st + 6;
    if (s.charCodeAt(a) === 13) a++;
    if (s.charCodeAt(a) === 10) a++;
    if (!(bytes[a] === 0xff && bytes[a + 1] === 0xd8)) continue;
    let b = s.indexOf('endstream', a);
    if (b < 0) continue;
    while (b > a && (bytes[b - 1] === 10 || bytes[b - 1] === 13)) b--;
    out.push({
      bytes: bytes.slice(a, b),
      w: wm ? +wm[1] : 0,
      h: hm ? +hm[1] : 0,
    });
    pos = b;
  }

  const nPages = (s.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  const rots: number[] = [];
  const re = /\/Rotate\s+(-?\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    rots.push(((+m[1] % 360) + 360) % 360);
  }
  return { imgs: out, nPages, rots };
}

async function pdfPagesViaPdfJs(bytes: Uint8Array): Promise<RawPageImage[]> {
  const wasmUrl = new URL(`${import.meta.env.BASE_URL}pdfjs-wasm/`, window.location.href).href;
  const doc = await pdfjsLib.getDocument({
    data: bytes,
    wasmUrl,
    useSystemFonts: false,
  }).promise;

  const out: RawPageImage[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const longSide1 = Math.max(vp1.width, vp1.height);
    const targetLong = Math.max(2200, Math.min(2600, Math.round(longSide1 * (200 / 72))));
    const renderScale = longSide1 > 0 ? targetLong / longSide1 : 200 / 72;
    const vp = page.getViewport({ scale: renderScale });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Αδυναμία απόδοσης σελίδας PDF.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
    out.push({ data: ctx.getImageData(0, 0, c.width, c.height), hint: 0 });
  }
  return out;
}

async function loadPdfPageImages(blob: Blob): Promise<RawPageImage[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  try {
    const x = extractJpegs(bytes);
    const big = x.imgs.filter((i) => i.w >= 800 && i.h >= 800);
    if (
      big.length > 0 &&
      (x.nPages === 0 || big.length === x.nPages) &&
      big.length === x.imgs.length
    ) {
      const out: RawPageImage[] = [];
      for (let i = 0; i < big.length; i++) {
        const data = await blobToImageData(
          new Blob([big[i].bytes.slice().buffer], { type: 'image/jpeg' })
        );
        const rot = x.rots.length === big.length ? x.rots[i] : x.rots[0] || 0;
        out.push({ data, hint: Math.round(rot / 90) % 4 });
      }
      return out;
    }
  } catch {
    // Fallback to pdf.js
  }
  return pdfPagesViaPdfJs(bytes);
}

const WORKER_SRC = `
function b64(s) {
  var bin = atob(s), a = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}
var NB = FORM.SIG_W * FORM.SIG_H;
function unpack(s) {
  var pk = b64(s), bits = new Uint8Array(NB);
  for (var i = 0; i < NB; i++) bits[i] = (pk[i >> 3] >> (i & 7)) & 1;
  return bits;
}
self.onmessage = function (ev) {
  var m = ev.data;
  if (m.type === 'init') {
    var all = JSON.parse(m.tpl).map(function (t, i) {
      var a = b64(t.d), d = new Float32Array(a.length);
      for (var k = 0; k < a.length; k++) d[k] = a[k] / 255;
      var pt = OCR.prepTemplate({ ch: t.ch, st: t.st, w: t.w, n: t.n, rep: t.rep, syn: t.syn, d: d });
      pt.idx = i;
      return pt;
    });
    self.TAll = all;
    self.TR = all.filter(function (t) { return t.st === 'R'; });
    self.TR.forEach(function (t, i) { t.idx = i; });
    self.X = JSON.parse(m.ex).map(function (e) {
      return { t: e.t, sig: FORM.sigFromBits(unpack(e.b)) };
    });
    postMessage({ type: 'ready' });
  } else if (m.type === 'lineAll') {
    var g = OCR.readLine(m.li, self.TAll);
    postMessage({
      type: 'done',
      id: m.id,
      glyphs: g.map(function (q) {
        return {
          k: q.t.idx,
          ch: q.ch,
          st: q.st,
          x: q.x,
          w: q.w,
          dy: q.dy,
          cost: q.cost,
          margin: q.margin,
          alt: q.alt,
          e2: q.e2,
          t2: q.t2,
          syn: q.syn,
          rp: q.rp,
          rn: q.rn
        };
      })
    });
  } else if (m.type === 'lineR') {
    var gr = OCR.readLine(m.li, self.TR);
    postMessage({
      type: 'done',
      id: m.id,
      glyphs: gr.map(function (q) {
        return {
          k: q.t.idx,
          ch: q.ch,
          st: q.st,
          x: q.x,
          w: q.w,
          dy: q.dy,
          cost: q.cost,
          margin: q.margin,
          alt: q.alt,
          e2: q.e2,
          t2: q.t2,
          syn: q.syn,
          rp: q.rp,
          rn: q.rn
        };
      })
    });
  } else if (m.type === 'title') {
    postMessage({
      type: 'done',
      id: m.id,
      ranked: FORM.rankTitles(FORM.sigFromBits(m.bits), self.X)
    });
  }
};
`;

interface WorkerJob {
  kind: 'lineAll' | 'lineR' | 'title';
  li?: any;
  bits?: Uint8Array;
  glyphs?: any[];
  ranked?: any[];
  [key: string]: any;
}

class OcrWorkerPool {
  private workers: Worker[] = [];
  private readyPromise: Promise<void> | null = null;
  private workerUrl: string | null = null;

  constructor(private assets: LoadedOcrAssets) {}

  private initWorkers() {
    if (this.readyPromise) return this.readyPromise;
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    const blob = new Blob(
      [this.assets.engineCode, '\n', this.assets.formCode, '\n', WORKER_SRC],
      { type: 'text/javascript' }
    );
    this.workerUrl = URL.createObjectURL(blob);

    const readyList: Promise<void>[] = [];
    for (let i = 0; i < n; i++) {
      const w = new Worker(this.workerUrl);
      const p = new Promise<void>((resolve, reject) => {
        w.onmessage = (ev) => {
          if (ev.data && ev.data.type === 'ready') resolve();
        };
        w.onerror = (err) => reject(err);
      });
      w.postMessage({
        type: 'init',
        tpl: this.assets.tplText,
        ex: this.assets.titlesRawJson,
      });
      this.workers.push(w);
      readyList.push(p);
    }

    this.readyPromise = Promise.race([
      Promise.all(readyList).then(() => undefined),
      new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error('worker timeout')), 25000)
      ),
    ]);

    return this.readyPromise;
  }

  async run(
    jobs: WorkerJob[],
    onProgress: (done: number) => void,
    signal?: AbortSignal
  ) {
    if (jobs.length === 0) return;

    const liMsg = (li: any) => ({
      w: li.w,
      ink: li.ink,
      colE: li.colE,
      rmin: li.rmin,
      rmax: li.rmax,
    });

    let done = 0;
    try {
      await this.initWorkers();
      if (signal?.aborted) throw new Error('Ακυρώθηκε.');

      await new Promise<void>((resolve, reject) => {
        let next = 0;
        let active = 0;
        let settled = false;

        const onAbort = () => {
          if (!settled) {
            settled = true;
            reject(new Error('Ακυρώθηκε.'));
          }
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        const feed = (w: Worker) => {
          if (settled) return;
          if (signal?.aborted) {
            onAbort();
            return;
          }
          if (next >= jobs.length) {
            if (active === 0) {
              settled = true;
              signal?.removeEventListener('abort', onAbort);
              resolve();
            }
            return;
          }
          const id = next++;
          active++;
          const j = jobs[id];
          if (j.kind === 'title') {
            w.postMessage({ type: 'title', id, bits: j.bits });
          } else {
            w.postMessage({ type: j.kind, id, li: liMsg(j.li) });
          }
        };

        for (const w of this.workers) {
          w.onmessage = (ev) => {
            if (settled) return;
            const m = ev.data;
            if (!m || m.type !== 'done') return;
            const j = jobs[m.id];
            if (j.kind === 'title') {
              j.ranked = m.ranked;
            } else {
              const tList = j.kind === 'lineAll' ? this.assets.tplAll : this.assets.tplR;
              j.glyphs = m.glyphs.map((g: any) => Object.assign(g, { t: tList[g.k] }));
            }
            active--;
            done++;
            onProgress(done);
            feed(w);
          };
          w.onerror = (err) => {
            if (!settled) {
              settled = true;
              signal?.removeEventListener('abort', onAbort);
              reject(err);
            }
          };
          feed(w);
        }
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      this.dispose();
      // Main-thread fallback
      for (const j of jobs) {
        if (signal?.aborted) throw new Error('Ακυρώθηκε.');
        if (j.kind === 'title' && !j.ranked) {
          j.ranked = this.assets.F.rankTitles(
            this.assets.F.sigFromBits(j.bits),
            this.assets.exemplars
          );
          done++;
          onProgress(done);
        } else if (j.kind !== 'title' && !j.glyphs) {
          const tList = j.kind === 'lineAll' ? this.assets.tplAll : this.assets.tplR;
          j.glyphs = this.assets.E.readLine(j.li, tList);
          done++;
          onProgress(done);
        }
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  }

  dispose() {
    for (const w of this.workers) {
      try {
        w.terminate();
      } catch {
        // ignore
      }
    }
    this.workers = [];
    this.readyPromise = null;
    if (this.workerUrl) {
      URL.revokeObjectURL(this.workerUrl);
      this.workerUrl = null;
    }
  }
}

function buildColleagueKnowledge(
  colleagues: SheetColleague[],
  firstsSeed: Record<string, string[]>,
  firstsKnownSeed: string[]
) {
  const rosterKeys = new Set<string>();
  const firstsKnown = new Set<string>(firstsKnownSeed || []);
  const bySurnameFirsts = new Map<string, Set<string>>();

  for (const [k, list] of Object.entries(firstsSeed || {})) {
    const key = surnameKey(k);
    if (!key) continue;
    rosterKeys.add(key);
    const set = bySurnameFirsts.get(key) || new Set<string>();
    for (const f of list) {
      const nf = normalizeFirstAbbrev(f);
      if (nf) {
        set.add(nf);
        firstsKnown.add(nf.replace(/\.$/, ''));
      }
    }
    if (set.size) bySurnameFirsts.set(key, set);
  }

  for (const c of colleagues) {
    const sk = surnameKey(c.lastName);
    if (!sk || sk.length < 2) continue;
    rosterKeys.add(sk);
    const fn = surnameKey(c.firstName).replace(/\s+/g, '');
    if (fn.length >= 3) {
      const set = bySurnameFirsts.get(sk) || new Set<string>();
      const abbrev4 = fn.length >= 4 ? fn.slice(0, 4) : fn;
      firstsKnown.add(abbrev4);
      set.add(`${abbrev4}.`);
      if (fn.length <= 5) {
        set.add(`${fn}.`);
      }
      bySurnameFirsts.set(sk, set);
    }
  }

  return { rosterKeys, firstsKnown, bySurnameFirsts };
}

function quickScorePeri(
  pg: any,
  assets: LoadedOcrAssets
): { sc: number; hasPeriSignals: boolean } {
  const { E, tplAll } = assets;
  if (!pg.lay.cols.length || pg.lay.cols.length > 4) {
    return { sc: Infinity, hasPeriSignals: false };
  }
  const allColLines = pg.lay.cols.flatMap((c: any) => c.lines || []);
  const lines = allColLines.slice(1, 14);
  if (lines.length < 2) {
    return { sc: Infinity, hasPeriSignals: false };
  }
  const rel: number[] = [];
  let periMarkers = 0;
  for (const L of lines) {
    const li = E.lineImage(pg.im, pg.an, L, pg.slope);
    const glyphs = E.decode(li, tplAll).glyphs;
    const text = E.toText(glyphs);
    if (
      /^(ΟΔ|ΣΥ|ΤΡ)[-–]/.test(text) ||
      /Ε\.?Α\.?\s*\d{3,6}/.test(text) ||
      /ΤΟΜΕΑΣ|ΑΚΙΝΗΤ|Δ\/ΝΣΗ|ΕΠΟΠΤΗ|ΠΡΟΣΑΓΩΓ|ΣΥΝΟΔΕΙΑ|ΠΥΡΑΣΦΑΛ|ΥΠΗΡΕΣ|ΚΕΝΤΡΟ/.test(text)
    ) {
      periMarkers++;
    }
    for (const g of glyphs) {
      rel.push(g.cost / (g.e2 + g.t2 + 1e-6));
    }
  }
  if (rel.length < 10) return { sc: Infinity, hasPeriSignals: false };
  return { sc: E.median(rel), hasPeriSignals: periMarkers >= 1 };
}

const EA_RE = /([ΕE]\.?\s*[ΑA]\.?\s*[-.:]*\s*)(\d{3,6})/i;

function parsePatrolHead(rawHead: string): {
  callsign: string;
  vehicle: string;
  dutyLocation: string;
} {
  const cleaned = (rawHead || '').replace(/^\s*\d+\)\s*/, '').trim();
  const m = EA_RE.exec(cleaned);
  if (!m) {
    return {
      callsign: '',
      vehicle: '',
      dutyLocation: cleaned,
    };
  }
  const before = cleaned.slice(0, m.index).trim();
  const vehicle = `Ε.Α.${m[2]}`;
  const after = cleaned.slice(m.index + m[0].length).trim();
  return {
    callsign: before,
    vehicle,
    dutyLocation: after,
  };
}

function expandRoleLabel(role: string): string {
  if (role === 'ΟΔ') return 'Οδηγός (ΟΔ)';
  if (role === 'ΣΥ') return 'Συνοδηγός (ΣΥ)';
  if (role === 'ΤΡ') return 'Τρίτος (ΤΡ)';
  return role || 'Υπάλληλος';
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const CANONICAL_SHIFTS = ['05:30-13:00', '13:00-21:00', '21:00-05:30'] as const;

function readPeriHeaderHours(pg: any, docDate: any, digitT: DigitData): string {
  if (!pg?.im || !pg?.an?.lv || !digitT?.t?.length) return '';
  const { w, g } = pg.im as { w: number; g: Uint8Array };
  const { paper, ink } = pg.an.lv as { paper: number; ink: number };
  const faint = Math.min(235, paper - 15);
  const cols = (pg.lay?.cols || []) as Array<any>;
  const top = cols.length ? Math.min(...cols.map((c) => c.boxes[0].y0)) : pg.im.h;
  const dateLine = docDate?.ref?.line;
  const dateYMid = dateLine ? (dateLine.y0 + dateLine.y1) / 2 : null;
  const dateX1 = dateLine ? dateLine.x1 : 0;

  const outLines = (pg.lay?.outLines || []) as Array<any>;
  const cands = outLines
    .filter(
      (L) =>
        L.y1 < top &&
        L.x1 - L.x0 > 100 &&
        L.y1 - L.y0 >= 12 &&
        L.y1 - L.y0 <= 34
    )
    .sort((a, b) => {
      const aMatch = dateYMid !== null && Math.abs((a.y0 + a.y1) / 2 - dateYMid) <= 18 && a.x0 >= dateX1 ? 0 : 1;
      const bMatch = dateYMid !== null && Math.abs((b.y0 + b.y1) / 2 - dateYMid) <= 18 && b.x0 >= dateX1 ? 0 : 1;
      return aMatch - bMatch;
    });

  let bestShift = '';
  let bestScore = -Infinity;

  for (const L of cands) {
    const cs = (pg.an.glyphs as Array<any>)
      .filter(
        (c) =>
          c.x0 >= L.x0 - 4 &&
          c.x1 <= L.x1 + 4 &&
          (c.y0 + c.y1) / 2 >= L.y0 - 6 &&
          (c.y0 + c.y1) / 2 <= L.y1 + 6
      )
      .sort((a, b) => a.x0 - b.x0);

    const small = cs.filter((c) => c.y1 - c.y0 <= 8 && c.x1 - c.x0 <= 8);
    const colons: number[] = [];
    for (let i = 0; i < small.length; i++) {
      for (let j = i + 1; j < small.length; j++) {
        const a = small[i];
        const b = small[j];
        if (
          b.y0 > a.y1 &&
          Math.abs(a.x0 + a.x1 - (b.x0 + b.x1)) / 2 < 5 &&
          b.y0 - a.y1 < 14
        ) {
          colons.push(Math.max(a.x1, b.x1));
        }
      }
    }
    if (colons.length < 2) continue;

    for (let i = 0; i < colons.length - 1; i++) {
      const c1 = colons[i];
      const c2 = colons[i + 1];
      if (c2 - c1 < 55 || c2 - c1 > 125) continue;

      const hY0 = Math.max(0, L.y0 - 1);
      const hY1 = Math.min(pg.im.h - 1, L.y1 + 1);
      const xStart = Math.max(0, c1 - 48);
      const xEnd = Math.min(w, c2 + 45);
      const colDark: number[] = [];
      for (let x = xStart; x < xEnd; x++) {
        let s = 0;
        for (let y = hY0; y <= hY1; y++) {
          s += Math.max(0, paper - g[y * w + x]);
        }
        colDark.push(s / ((hY1 - hY0 + 1) * Math.max(1, paper - ink)));
      }

      const boxes: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
      let st = -1;
      for (let x = 0; x <= colDark.length; x++) {
        const on = x < colDark.length && colDark[x] > 0.06;
        if (on && st < 0) st = x;
        if (!on && st >= 0) {
          const bx0 = xStart + st;
          const bx1 = xStart + x;
          if (bx1 - bx0 >= 6) {
            let y0 = hY1;
            let y1 = hY0;
            for (let yy = hY0; yy <= hY1; yy++) {
              for (let xx = bx0; xx < bx1; xx++) {
                if (g[yy * w + xx] < faint) {
                  if (yy < y0) y0 = yy;
                  if (yy > y1) y1 = yy;
                }
              }
            }
            if (y1 - y0 >= 11) {
              boxes.push({ x0: bx0, x1: bx1, y0, y1: y1 + 1 });
            }
          }
          st = -1;
        }
      }

      const digitBoxes = boxes
        .map((q) => {
          const qw = q.x1 - q.x0;
          const qh = q.y1 - q.y0;
          const img = new Float32Array(digitT.TW * digitT.TH);
          for (let y = 0; y < digitT.TH; y++) {
            for (let x = 0; x < digitT.TW; x++) {
              const sx = Math.min(
                w - 1,
                Math.floor(q.x0 + ((x + 0.5) * qw) / digitT.TW)
              );
              const sy = Math.floor(q.y0 + ((y + 0.5) * qh) / digitT.TH);
              const v = (paper - g[sy * w + sx]) / Math.max(1, paper - ink);
              img[y * digitT.TW + x] = Math.max(0, Math.min(1, v));
            }
          }
          const asp = qw / qh;
          const byCh: Record<string, number> = {};
          let best: { ch: string; r: number } | null = null;
          for (const t of digitT.t) {
            let sab = 0,
              saa = 0,
              sbb = 0,
              sa = 0,
              sb = 0;
            const n = img.length;
            for (let k = 0; k < n; k++) {
              const a = img[k];
              const b = t.d[k];
              sab += a * b;
              saa += a * a;
              sbb += b * b;
              sa += a;
              sb += b;
            }
            const r =
              (sab - (sa * sb) / n) /
                Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n) + 1e-9) -
              0.5 * Math.abs(Math.log(asp / t.aspect));
            if (byCh[t.ch] === undefined || r > byCh[t.ch]) {
              byCh[t.ch] = r;
            }
            if (!best || r > best.r) best = { ch: t.ch, r };
          }
          return { best: best || { ch: '?', r: -1 }, byCh };
        })
        .filter((b) => /\d/.test(b.best.ch) && b.best.r >= 0.15);

      if (digitBoxes.length !== 8) continue;

      const raw8 = digitBoxes.map((d) => d.best.ch).join('');
      const freeAvg = digitBoxes.reduce((sum, d) => sum + d.best.r, 0) / 8;
      const freeMinR = Math.min(...digitBoxes.map((d) => d.best.r));
      const hmFree = /^(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(raw8);
      const freeValid = Boolean(
        hmFree && +hmFree[1] <= 23 && +hmFree[2] <= 59 && +hmFree[3] <= 23 && +hmFree[4] <= 59
      );

      const canonScores = CANONICAL_SHIFTS.map((cs) => {
        const c8 = cs.replace(/[:-]/g, '');
        let sum = 0;
        for (let di = 0; di < 8; di++) {
          sum += digitBoxes[di].byCh[c8[di]] ?? -1;
        }
        return { cs, avg: sum / 8 };
      }).sort((a, b) => b.avg - a.avg);

      let chosen = '';
      let chosenScore = 0;
      if (freeValid && freeMinR >= 0.38 && canonScores[0].avg < freeAvg - 0.08) {
        chosen = `${raw8.slice(0, 2)}:${raw8.slice(2, 4)}-${raw8.slice(4, 6)}:${raw8.slice(6, 8)}`;
        chosenScore = freeAvg;
      } else if (
        canonScores[0].avg >= 0.25 &&
        canonScores[0].avg - canonScores[1].avg >= 0.10
      ) {
        chosen = canonScores[0].cs;
        chosenScore = canonScores[0].avg;
      } else if (freeValid && freeAvg >= 0.36) {
        chosen = `${raw8.slice(0, 2)}:${raw8.slice(2, 4)}-${raw8.slice(4, 6)}:${raw8.slice(6, 8)}`;
        chosenScore = freeAvg;
      }

      if (chosen && chosenScore > bestScore) {
        bestScore = chosenScore;
        bestShift = chosen;
      }
    }
  }

  return bestShift;
}

function readPeriHeaderDate(pg: any, digitT: DigitData): string {
  if (!pg?.im || !pg?.an?.lv || !digitT?.t?.length) return '';
  const { w, g } = pg.im as { w: number; g: Uint8Array };
  const { paper, ink } = pg.an.lv as { paper: number; ink: number };
  const faint = Math.min(235, paper - 15);
  const cols = (pg.lay?.cols || []) as Array<any>;
  const top = cols.length ? Math.min(...cols.map((c) => c.boxes[0].y0)) : pg.im.h;

  const outLines = ((pg.lay?.outLines || []) as Array<any>)
    .filter(
      (L) =>
        L.y1 < top &&
        L.x1 - L.x0 > 120 &&
        L.y1 - L.y0 >= 12 &&
        L.y1 - L.y0 <= 36
    )
    .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);

  for (const L of outLines) {
    const cs = (pg.an.glyphs as Array<any>)
      .filter(
        (c) =>
          c.x0 >= L.x0 - 4 &&
          c.x1 <= L.x1 + 4 &&
          (c.y0 + c.y1) / 2 >= L.y0 - 6 &&
          (c.y0 + c.y1) / 2 <= L.y1 + 6
      )
      .sort((a, b) => a.x0 - b.x0);

    const small = cs.filter((c) => c.y1 - c.y0 <= 8 && c.x1 - c.x0 <= 8);
    const colons: number[] = [];
    for (let i = 0; i < small.length; i++) {
      for (let j = i + 1; j < small.length; j++) {
        const a = small[i];
        const b = small[j];
        if (
          b.y0 > a.y1 &&
          Math.abs(a.x0 + a.x1 - (b.x0 + b.x1)) / 2 < 5 &&
          b.y0 - a.y1 < 14
        ) {
          colons.push(Math.max(a.x1, b.x1));
        }
      }
    }

    for (const cX of colons) {
      const hY0 = Math.max(0, L.y0 - 2);
      const hY1 = Math.min(pg.im.h - 1, L.y1 + 2);
      const xStart = Math.max(0, cX + 2);
      const xEnd = Math.min(w, L.x1 + 8);
      if (xEnd - xStart < 90) continue;

      const colDark: number[] = [];
      for (let x = xStart; x < xEnd; x++) {
        let s = 0;
        for (let y = hY0; y <= hY1; y++) {
          s += Math.max(0, paper - g[y * w + x]);
        }
        colDark.push(s / ((hY1 - hY0 + 1) * Math.max(1, paper - ink)));
      }

      const boxes: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
      let st = -1;
      for (let x = 0; x <= colDark.length; x++) {
        const on = x < colDark.length && colDark[x] > 0.06;
        if (on && st < 0) st = x;
        if (!on && st >= 0) {
          const bx0 = xStart + st;
          const bx1 = xStart + x;
          if (bx1 - bx0 >= 5) {
            let y0 = hY1;
            let y1 = hY0;
            for (let yy = hY0; yy <= hY1; yy++) {
              for (let xx = bx0; xx < bx1; xx++) {
                if (g[yy * w + xx] < faint) {
                  if (yy < y0) y0 = yy;
                  if (yy > y1) y1 = yy;
                }
              }
            }
            if (y1 - y0 >= 11) {
              boxes.push({ x0: bx0, x1: bx1, y0, y1: y1 + 1 });
            }
          }
          st = -1;
        }
      }

      let raw = '';
      for (const q of boxes) {
        const qw = q.x1 - q.x0;
        const qh = q.y1 - q.y0;
        const img = new Float32Array(digitT.TW * digitT.TH);
        for (let y = 0; y < digitT.TH; y++) {
          for (let x = 0; x < digitT.TW; x++) {
            const sx = Math.min(w - 1, Math.floor(q.x0 + ((x + 0.5) * qw) / digitT.TW));
            const sy = Math.floor(q.y0 + ((y + 0.5) * qh) / digitT.TH);
            const v = (paper - g[sy * w + sx]) / Math.max(1, paper - ink);
            img[y * digitT.TW + x] = Math.max(0, Math.min(1, v));
          }
        }
        const asp = qw / qh;
        let best: { ch: string; r: number } | null = null;
        for (const t of digitT.t) {
          let sab = 0,
            saa = 0,
            sbb = 0,
            sa = 0,
            sb = 0;
          const n = img.length;
          for (let k = 0; k < n; k++) {
            const a = img[k];
            const b = t.d[k];
            sab += a * b;
            saa += a * a;
            sbb += b * b;
            sa += a;
            sb += b;
          }
          const r =
            (sab - (sa * sb) / n) /
              Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n) + 1e-9) -
            0.5 * Math.abs(Math.log(asp / t.aspect));
          if (!best || r > best.r) best = { ch: t.ch, r };
        }
        if (best && best.r >= 0.25) {
          raw += best.ch;
        }
      }

      const m = /(\d{1,2})\/(\d{1,2})\/(20\d{2})/.exec(raw);
      if (m) {
        const d = +m[1];
        const mo = +m[2];
        const y = +m[3];
        if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
          return `${pad2(d)}/${pad2(mo)}/${y}`;
        }
      }
    }
  }
  return '';
}

function cleanCategoryOcrText(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/:/g, '')
    .replace(/1/g, 'Ι')
    .replace(/0/g, 'Ο')
    .replace(/([Α-ΩΪΫ])\.(?=[Α-ΩΪΫ])/g, '$1')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveFormCategoryName(
  rawOcr: string,
  ranked: Array<{ t: string; r: number }> | undefined,
  F: any,
  E: any
): string {
  const cleaned = cleanCategoryOcrText(rawOcr);
  const candidates: string[] = Array.isArray(F?.TITLES) ? F.TITLES : [];
  const normKey = (s: string) =>
    surnameKey(s)
      .replace(/[^A-ZΑ-Ω0-9]/g, '')
      .trim();

  const ocrFlat = normKey(cleaned);
  if (ocrFlat.length >= 4 && candidates.length) {
    let bestTitle = '';
    let bestScore = Infinity;
    for (const cand of candidates) {
      const cFlat = normKey(cand);
      if (!cFlat) continue;
      const dist = E.lev(ocrFlat, cFlat) as number;
      const maxLen = Math.max(ocrFlat.length, cFlat.length);
      if (dist <= Math.max(2, Math.floor(maxLen * 0.3))) {
        const score = dist / maxLen;
        if (score < bestScore) {
          bestScore = score;
          bestTitle = cand;
        }
      }
    }
    if (bestTitle) return bestTitle;
  }

  if (ranked && ranked.length) {
    const top = ranked[0];
    const second = ranked[1];
    if (top && top.r >= 0.72 && (!second || top.r - second.r >= 0.05)) {
      return top.t;
    }
  }

  return cleaned;
}

export async function parseRosterPdfWithOcr(
  blob: Blob,
  colleagues: SheetColleague[],
  options: {
    onProgress?: (p: OcrProgress) => void;
    signal?: AbortSignal;
  } = {}
): Promise<ParsedRoster> {
  const startedAt = Date.now();
  const elapsed = () => Math.max(0, Math.floor((Date.now() - startedAt) / 1000));

  const report = (
    phase: string,
    pageIndex: number,
    totalPages: number,
    doneJobs: number,
    totalJobs: number
  ) => {
    options.onProgress?.({
      phase,
      pageIndex,
      totalPages,
      doneJobs,
      totalJobs,
      elapsedSeconds: elapsed(),
    });
  };

  report('Φόρτωση μηχανής ανάγνωσης...', 0, 1, 0, 1);
  const assets = await loadOcrAssets();
  if (options.signal?.aborted) throw new Error('Ακυρώθηκε.');

  report('Εξαγωγή σελίδων PDF...', 0, 1, 0, 1);
  const pageImages = await loadPdfPageImages(blob);
  if (!pageImages.length) {
    throw new Error('Δεν βρέθηκαν σελίδες στο αρχείο PDF.');
  }
  if (options.signal?.aborted) throw new Error('Ακυρώθηκε.');

  const { E, F, R } = assets;
  const { rosterKeys, firstsKnown, bySurnameFirsts } = buildColleagueKnowledge(
    colleagues,
    assets.firstsSeed,
    assets.firstsKnownSeed
  );

  const pool = new OcrWorkerPool(assets);
  const allAssignments: RosterAssignment[] = [];
  let detectedDate = '';
  let detectedDateFromForm = false;
  let detectedHours = '';
  let detectedHoursFromForm = false;
  let detectedDepartment = "Δ/ΝΣΗ ΑΜΕΣΗΣ ΔΡΑΣΗΣ ΑΤΤΙΚΗΣ";
  let detectedServiceTitle = 'ΥΠΗΡΕΣΙΑ - ΑΛΛΑΓΗ ΠΕΡΙΠΟΛΙΚΩΝ';
  let totalPatrolStaff: number | null = null;
  let totalStations: number | null = null;
  let rowCounter = 0;
  let recognizedPages = 0;
  const unrecognizedPages: number[] = [];

  try {
    for (let idx = 0; idx < pageImages.length; idx++) {
      if (options.signal?.aborted) throw new Error('Ακυρώθηκε.');
      const src = pageImages[idx];
      const totalPages = pageImages.length;

      report(`Ανάλυση διάταξης σελίδας ${idx + 1}/${totalPages}...`, idx, totalPages, 0, 1);
      await new Promise((r) => setTimeout(r, 10));

      const raw = E.fromRGBA(src.data.data, src.data.width, src.data.height, 4);

      // 1) Try detecting «Κατάσταση Προσωπικού» (Page 1 type) & «Υπηρεσία Περιπολικών» (Page 2 type)
      const formOrder = raw.w > raw.h ? [0, 2, 1, 3] : [1, 3, 0, 2];
      if (src.hint !== null && src.hint !== undefined) {
        const hi = formOrder.indexOf(src.hint);
        if (hi > 0) {
          formOrder.splice(hi, 1);
          formOrder.unshift(src.hint);
        }
      }

      const periOrder = raw.w > raw.h ? [1, 3, 0, 2] : [0, 2, 1, 3];
      if (src.hint !== null && src.hint !== undefined) {
        const hi = periOrder.indexOf(src.hint);
        if (hi > 0) {
          periOrder.splice(hi, 1);
          periOrder.unshift(src.hint);
        }
      }

      let bestForm: { pg: any; sc: number; k: number } | null = null;
      for (const k of formOrder) {
        try {
          const pg = F.preparePage(E.rot90(raw, k));
          const sc = R.quickScore(pg, assets.tplR);
          if (!bestForm || sc > bestForm.sc) bestForm = { pg, sc, k };
          if (sc >= 0.8) break;
        } catch {
          // ignore
        }
        await new Promise((r) => setTimeout(r, 0));
      }

      let bestPeri: { pg: any; sc: number; hasPeriSignals: boolean; k: number } | null = null;
      if (!bestForm || bestForm.sc < 0.75) {
        for (const k of periOrder) {
          try {
            const pg = E.preparePage(E.rot90(raw, k));
            const q = quickScorePeri(pg, assets);
            if (!bestPeri || q.sc < bestPeri.sc) {
              bestPeri = { pg, sc: q.sc, hasPeriSignals: q.hasPeriSignals, k };
            }
            if (q.sc < 0.10 && q.hasPeriSignals) break;
          } catch {
            // ignore
          }
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      const usePeri = Boolean(
        bestPeri &&
          ((bestPeri.sc < 0.25 && (bestPeri.hasPeriSignals || !bestForm || bestForm.sc < 0.45)) ||
            (bestPeri.hasPeriSignals && bestPeri.sc < 0.36 && (!bestForm || bestForm.sc < 0.55)))
      );
      const useForm = Boolean(!usePeri && bestForm && bestForm.sc >= 0.2);

      const fallbackPeri =
        !usePeri &&
        !useForm &&
        bestPeri &&
        bestPeri.pg?.lay?.cols?.length > 0 &&
        bestPeri.pg.lay.cols.length <= 4 &&
        (bestPeri.hasPeriSignals || !bestForm?.pg?.lay?.cols?.length);
      const fallbackForm =
        !usePeri &&
        !useForm &&
        !fallbackPeri &&
        bestForm &&
        bestForm.pg?.lay?.cols?.length > 0;

      if ((usePeri || fallbackPeri) && bestPeri) {
        recognizedPages++;
        const pg = bestPeri.pg;
        const rawJobs = E.jobs(pg) as Array<any>;
        const workerJobs: WorkerJob[] = rawJobs.map((j) => ({
          ...j,
          kind: 'lineAll' as const,
        }));

        report(
          `Ανάγνωση Περιπολικών (Σελ. ${idx + 1}/${totalPages})...`,
          idx,
          totalPages,
          0,
          workerJobs.length
        );
        await pool.run(
          workerJobs,
          (done) =>
            report(
              `Ανάγνωση Περιπολικών (Σελ. ${idx + 1}/${totalPages})...`,
              idx,
              totalPages,
              done,
              workerJobs.length
            ),
          options.signal
        );

        const doc = E.buildDoc(pg, workerJobs, rosterKeys, assets.tplAll);
        if (!detectedDate) {
          let periDigitDate = '';
          try {
            periDigitDate = readPeriHeaderDate(pg, assets.digitT);
          } catch {
            // ignore
          }
          if (periDigitDate) {
            detectedDate = periDigitDate;
          } else if (doc.date) {
            detectedDate = `${pad2(doc.date.d)}/${pad2(doc.date.m)}/${doc.date.y}`;
          }
        }
        if (doc.hours && !detectedHours) {
          detectedHours = doc.hours;
        }
        if (!detectedHours) {
          try {
            const h2 = readPeriHeaderHours(pg, doc.date, assets.digitT);
            if (h2) detectedHours = h2;
          } catch {
            // ignore
          }
        }
        if (typeof doc.general?.staff === 'number') {
          totalPatrolStaff = doc.general.staff;
        } else if (typeof doc.staff === 'number' && totalPatrolStaff === null) {
          totalPatrolStaff = doc.staff;
        }
        if (typeof doc.general?.stations === 'number') {
          totalStations = doc.general.stations;
        } else if (typeof doc.stations === 'number' && totalStations === null) {
          totalStations = doc.stations;
        }

        const docCenters = (doc.centers || []) as Array<any>;
        const validThreeCenters = ['Α ΚΕΝΤΡΟ', 'Β ΚΕΝΤΡΟ', 'Ε ΚΕΝΤΡΟ'];

        const inferCenterFromTitles = (items: Array<any>): string => {
          const allTitles = (items || [])
            .filter((it) => it.type === 'title')
            .map((it) => String(it.text || '').toUpperCase())
            .join(' ');
          if (allTitles.includes('ΑΘΗΝΩΝ')) return 'Α ΚΕΝΤΡΟ';
          if (allTitles.includes('ΠΕΙΡΑΙΑ') || allTitles.includes('ΔΥΤΙΚΗΣ')) return 'Β ΚΕΝΤΡΟ';
          if (allTitles.includes('ΒΟΡ') || allTitles.includes('ΝΟΤ')) return 'Ε ΚΕΝΤΡΟ';
          return '';
        };

        docCenters.forEach((cen: any, cenIdx: number) => {
          const rawLabel = String(cen.label || '').trim().toUpperCase();
          const titleCenter = inferCenterFromTitles(cen.items || []);
          const exactMatch = /^(Α|Β|Ε)\s*ΚΕΝΤΡΟ$/i.exec(rawLabel);
          const fuzzyCenter =
            exactMatch
              ? `${exactMatch[1].toUpperCase()} ΚΕΝΤΡΟ`
              : (E.fuzzy(rawLabel, validThreeCenters, 2) as string | null) || '';

          const centerOnly =
            titleCenter ||
            fuzzyCenter ||
            (docCenters.length === 3 ? validThreeCenters[cenIdx] : '') ||
            '';

          let currentSection = '';
          for (const it of cen.items || []) {
            if (it.type === 'title') {
              // Sub-directory title is not appended to centerOnly so Κέντρο remains cleanly Α/Β/Ε ΚΕΝΤΡΟ
            } else if (it.type === 'section') {
              currentSection = it.name || '';
            } else if (it.type === 'entry') {
              const { callsign, vehicle, dutyLocation } = parsePatrolHead(it.head || '');
              const centerLabel = centerOnly;
              const dutyCategory = currentSection || 'ΤΟΜΕΑΣ';

              const crewList = (it.crew || []).map((c: any) => {
                let first = c.first || '';
                const fsKnown = bySurnameFirsts.get(surnameKey(c.surname));
                if (c.firstTok && first && fsKnown && fsKnown.size && !fsKnown.has(first)) {
                  const cands = Array.from(fsKnown).filter(
                    (f) => E.lev(f, first) <= 2
                  );
                  if (cands.length) {
                    const ck = E.checkSpan(
                      c.ref.li,
                      c.firstTok,
                      first,
                      cands,
                      assets.byCharR
                    );
                    if (ck.best && ck.bestCost <= ck.own + E.P.nameTol) {
                      first = ck.best;
                    }
                  }
                }
                return {
                  role: c.role || '',
                  rank: c.rank || '',
                  surname: c.surname || '',
                  first,
                };
              });

              for (let ci = 0; ci < crewList.length; ci++) {
                const me = crewList[ci];
                const partnerEntries: RosterPartner[] = (crewList as Array<{
                  role: string;
                  rank: string;
                  surname: string;
                  first: string;
                }>)
                  .filter((_, oi) => oi !== ci)
                  .map((o) => ({
                    role: (o.role || '').trim(),
                    name: `${o.rank} ${o.surname}${o.first ? ' ' + o.first : ''}`.trim(),
                  }))
                  .filter((p) => Boolean(p.name));

                rowCounter++;
                allAssignments.push({
                  id: `row-${rowCounter}`,
                  page: idx + 1,
                  rawEntry: `${me.role}-${me.rank} ${me.surname} ${me.first}`.trim(),
                  rank: me.rank,
                  lastName: me.surname,
                  firstNameAbbrev: me.first,
                  dutyCategory,
                  dutyType: 'patrol',
                  center: centerLabel,
                  dutyLocation: dutyLocation || '',
                  callsign,
                  vehicle,
                  role: expandRoleLabel(me.role),
                  partner: partnerEntries.map((p) => p.name).join(' / '),
                  partners: partnerEntries,
                });
              }
            }
          }
        });
      } else if ((useForm || fallbackForm) && bestForm) {
        recognizedPages++;
        const pg = bestForm.pg;
        const st = F.structure(pg);
        const workerJobs: WorkerJob[] = [];
        const lineJobMap = new Map<any, WorkerJob>();

        const titleItems = R.titleItems(st) as Array<{ band: any }>;
        for (const t of titleItems) {
          workerJobs.push({
            kind: 'title',
            bits: F.titleBits(pg, t.band),
            band: t.band,
          });
        }
        const nTitles = workerJobs.length;

        for (const col of st) {
          for (const it of col.items) {
            if (it.type === 'entry') {
              const j: WorkerJob = {
                kind: 'lineR',
                line: it.line,
                li: E.lineImage(pg.im, pg.an, it.line, pg.slope),
              };
              workerJobs.push(j);
              lineJobMap.set(it.line, j);
            }
          }
        }

        report(
          `Ανάγνωση Κατάστασης Προσωπικού (Σελ. ${idx + 1}/${totalPages})...`,
          idx,
          totalPages,
          0,
          workerJobs.length
        );
        await pool.run(
          workerJobs,
          (done) =>
            report(
              `Ανάγνωση Κατάστασης Προσωπικού (Σελ. ${idx + 1}/${totalPages})...`,
              idx,
              totalPages,
              done,
              workerJobs.length
            ),
          options.signal
        );

        const cats = R.categories(
          pg,
          st,
          assets.exemplars,
          workerJobs.slice(0, nTitles)
        ) as Array<{
          name: string | null;
          bands: Array<{ band: any; dec?: any }>;
          entries: Array<{ line: any }>;
        }>;

        const dateRes = R.dateOf(pg, assets.tplD, assets.digitT);
        if (dateRes && dateRes.d && (!detectedDate || !detectedDateFromForm)) {
          detectedDate = `${pad2(dateRes.d)}/${pad2(dateRes.m)}/${dateRes.y}`;
          detectedDateFromForm = true;
        }
        try {
          const hrsRes = F.readHours(pg, dateRes, assets.digitT);
          if (hrsRes && hrsRes.ok && (!detectedHours || !detectedHoursFromForm)) {
            detectedHours = `${hrsRes.from}-${hrsRes.to}`;
            detectedHoursFromForm = true;
          }
        } catch {
          // ignore hours error
        }

        for (const cat of cats) {
          let categoryName = cat.name || '';
          const titleTpls = assets.tplB.length ? assets.tplB : assets.tplR;
          if (!categoryName && cat.bands && cat.bands[0]?.band && titleTpls.length) {
            try {
              const rt = F.readTitle(pg, cat.bands[0].band, titleTpls);
              const rawOcrText = rt && rt.glyphs?.length ? E.toText(rt.glyphs) : '';
              const titleJob = cat.bands[0]?.band
                ? workerJobs.slice(0, nTitles).find((j) => j.band === cat.bands[0].band)
                : undefined;
              categoryName = resolveFormCategoryName(rawOcrText, titleJob?.ranked, F, E);
            } catch {
              // ignore
            }
          }
          if (!categoryName) {
            categoryName = 'ΥΠΗΡΕΣΙΑ / ΚΑΤΑΣΤΑΣΗ ΠΡΟΣΩΠΙΚΟΥ';
          }

          const catNorm = surnameKey(categoryName);
          if (catNorm.includes('ΑΠΟΣΠΑΣ') || catNorm.includes('ΜΕΤΑΚΙΝΗΣ')) {
            continue;
          }

          const dType = inferDutyType(categoryName);
          const isDailyRest = catNorm.includes('ΑΝΑΠΑΥΣ');
          const formRole = isDailyRest
            ? 'Ημερήσια Ανάπαυση'
            : dType === 'leave'
            ? 'Άδεια / Απαλλαγή'
            : 'Εσωτερική Υπηρεσία';

          for (const ent of cat.entries) {
            const j = lineJobMap.get(ent.line);
            if (!j || !j.glyphs) continue;

            const res = R.entry(
              j.li,
              j.glyphs,
              rosterKeys,
              assets.byCharR,
              firstsKnown
            );
            const rank = res.parse?.rank || '';
            const lastName = res.status === 'bad' ? res.parse?.surname || '' : res.surname || '';
            let first = res.first || '';

            if (!lastName && !first) continue;

            // Check against colleague's known first-name abbreviation if uncertain
            const fsKnown = bySurnameFirsts.get(surnameKey(lastName));
            if (fsKnown && fsKnown.size && first && !fsKnown.has(first)) {
              const near = Array.from(fsKnown).find((f) => E.lev(f, first) <= 1);
              if (near && res.parse?.noisy) {
                first = near;
              }
            }

            rowCounter++;
            allAssignments.push({
              id: `row-${rowCounter}`,
              page: idx + 1,
              rawEntry: `${rank} ${lastName} ${first}`.trim(),
              rank,
              lastName,
              firstNameAbbrev: first,
              dutyCategory: categoryName,
              dutyType: dType,
              center: "Α' ΥΠΟΔΙΕΥΘΥΝΣΗ ΑΜΕΣΗΣ ΕΠΕΜΒΑΣΗΣ",
              dutyLocation: '',
              callsign: '',
              vehicle: '',
              role: formRole,
              partner: '',
            });
          }
        }
      } else {
        unrecognizedPages.push(idx + 1);
      }
    }

    if (recognizedPages === 0 && unrecognizedPages.length > 0) {
      throw new Error(
        `Δεν αναγνωρίστηκε το έντυπο υπηρεσίας στη σελίδα ${unrecognizedPages[0]}. Βεβαιωθείτε ότι η σάρωση είναι καθαρή (Α4, 200 dpi ή περισσότερο).`
      );
    }
  } finally {
    pool.dispose();
  }

  return {
    department: detectedDepartment,
    serviceTitle: detectedServiceTitle,
    date: detectedDate,
    shiftHours: detectedHours,
    totalPatrolStaff,
    totalStations,
    assignments: allAssignments,
  };
}
