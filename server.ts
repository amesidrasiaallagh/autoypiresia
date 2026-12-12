import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '35mb' }));

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Λείπει το GEMINI_API_KEY από τις ρυθμίσεις του διακομιστή (Settings > Secrets).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const ROSTER_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    department: { type: Type.STRING },
    serviceTitle: { type: Type.STRING },
    date: { type: Type.STRING },
    shiftHours: { type: Type.STRING },
    rows: {
      type: Type.ARRAY,
      description: 'Πλήρης λίστα ΟΛΩΝ των προσώπων σε ΟΛΕΣ τις σελίδες του PDF.',
      items: {
        type: Type.OBJECT,
        properties: {
          p: { type: Type.INTEGER, description: 'Αριθμός σελίδας' },
          r: { type: Type.STRING, description: 'Βαθμός χωρίς ΟΔ-/ΣΥ-' },
          l: { type: Type.STRING, description: 'Επώνυμο ΚΕΦΑΛΑΙΑ' },
          f: { type: Type.STRING, description: 'Όνομα ή συντομογραφία' },
          c: { type: Type.STRING, description: 'Ενότητα/Κατηγορία (π.χ. ΠΕΡΙΠΟΛΙΚΟ, ΓΡΑΜΜΑΤΕΙΑ, ΑΔΕΙΑ ΚΑΝΟΝΙΚΗ)' },
          loc: { type: Type.STRING, description: 'Τομέας/τοποθεσία ή ειδική υπηρεσία' },
          cs: { type: Type.STRING, description: 'Κωδικός σταθμού/περιπολικού ή ""' },
          v: { type: Type.STRING, description: 'Αριθμός οχήματος (π.χ. Ε.Α.36918) ή ""' },
          rl: { type: Type.STRING, description: 'Ρόλος (Οδηγός (ΟΔ), Συνοδηγός (ΣΥ), Υπάλληλος κλπ)' },
          pt: { type: Type.STRING, description: 'Συνεργάτης στο ίδιο όχημα/σταθμό ή ""' },
        },
        required: ['p', 'r', 'l', 'f', 'c', 'loc', 'cs', 'v', 'rl', 'pt'],
      },
    },
  },
  required: ['department', 'serviceTitle', 'date', 'shiftHours', 'rows'],
};

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

function normalizeHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function parseCsvMatrix(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim().length > 0));
}

function parseGoogleSheetUrl(input: string): { spreadsheetId: string; gid: string } | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  const idMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const spreadsheetId = idMatch
    ? idMatch[1]
    : /^[a-zA-Z0-9-_]{20,}$/.test(trimmed)
    ? trimmed
    : '';

  if (!spreadsheetId) return null;

  const gidMatch = trimmed.match(/[#&?]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : '0';
  return { spreadsheetId, gid };
}

app.post('/api/sheets/csv', async (req: Request, res: Response) => {
  try {
    const { url } = req.body as { url?: string };
    const parsed = parseGoogleSheetUrl(url || '');
    if (!parsed) {
      res.status(400).json({
        error:
          'Μη έγκυρος σύνδεσμος Google Sheets. Επικολλήστε ολόκληρο το URL από τη γραμμή διευθύνσεων του φύλλου σας.',
      });
      return;
    }

    const csvUrl = `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/export?format=csv&gid=${parsed.gid}&_=${Date.now()}`;
    const response = await fetch(csvUrl, {
      method: 'GET',
      redirect: 'follow',
      cache: 'no-store',
      headers: {
        Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.8',
        'Cache-Control': 'no-cache',
      },
    });

    if (response.status === 404) {
      res.status(404).json({
        error:
          'Δεν βρέθηκε το Υπολογιστικό Φύλλο (404). Ελέγξτε ότι αντιγράψατε σωστά τον σύνδεσμο από τη γραμμή διευθύνσεων.',
      });
      return;
    }

    if (response.status === 401 || response.status === 403) {
      res.status(403).json({
        error:
          'Δεν υπάρχει πρόσβαση ανάγνωσης στο Google Sheet. Στο "Κοινή Χρήση" (Share) ορίστε: "Όποιος έχει τον σύνδεσμο -> Αναγνώστης".',
      });
      return;
    }

    if (!response.ok) {
      res.status(response.status).json({
        error: `Σφάλμα φόρτωσης Google Sheet (${response.status}).`,
      });
      return;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const bodyText = await response.text();

    if (
      contentType.includes('text/html') ||
      bodyText.trimStart().startsWith('<')
    ) {
      res.status(403).json({
        error:
          'Το Google Sheet ζητά σύνδεση. Στο Google Sheets πατήστε "Κοινή Χρήση" και επιλέξτε "Όποιος έχει τον σύνδεσμο -> Αναγνώστης".',
      });
      return;
    }

    const matrix = parseCsvMatrix(bodyText);
    if (matrix.length === 0) {
      res.json({ colleagues: [], count: 0, spreadsheetId: parsed.spreadsheetId, gid: parsed.gid });
      return;
    }

    const firstRowNorm = matrix[0].map(normalizeHeader);
    const hasHeader = firstRowNorm.some(
      (h) => h.includes('ΕΠΩΝΥΜ') || h.includes('ΟΝΟΜ') || h.includes('EMAIL') || h.includes('ΒΑΘΜ')
    );

    let rankIdx = 0;
    let lastNameIdx = 1;
    let firstNameIdx = 2;
    let emailIdx = 3;
    let secondaryEmailIdx = 4;
    let customTextIdx = -1;

    if (hasHeader) {
      const findCol = (keywords: string[], fallback: number) => {
        const idx = firstRowNorm.findIndex((h) => keywords.some((k) => h.includes(k)));
        return idx >= 0 ? idx : fallback;
      };
      rankIdx = findCol(['ΒΑΘΜ'], 0);
      lastNameIdx = findCol(['ΕΠΩΝΥΜ', 'ΕΠΙΘΕΤ'], 1);
      firstNameIdx = findCol(['ΟΝΟΜ'], 2);

      const emailCols = firstRowNorm
        .map((h, i) => (h.includes('EMAIL') || h.includes('MAIL') ? i : -1))
        .filter((i) => i >= 0);

      if (emailCols.length > 0) {
        const primaryMatch = emailCols.find((i) => firstRowNorm[i].includes('1'));
        emailIdx = primaryMatch !== undefined ? primaryMatch : emailCols[0];
        const secondaryMatch = emailCols.find(
          (i) => i !== emailIdx && (firstRowNorm[i].includes('2') || firstRowNorm[i].includes('ΔΕΥΤ'))
        );
        const otherEmailCol = emailCols.find((i) => i !== emailIdx);
        secondaryEmailIdx =
          secondaryMatch !== undefined
            ? secondaryMatch
            : otherEmailCol !== undefined
            ? otherEmailCol
            : -1;
      } else {
        emailIdx = 3;
        secondaryEmailIdx = -1;
      }

      customTextIdx = findCol(['ΚΕΙΜΕΝ', 'ΣΗΜΕΙΩΣ'], -1);
    }

    const startRow = hasHeader ? 1 : 0;
    const colleagues = [];

    for (let i = startRow; i < matrix.length; i++) {
      const row = matrix[i];
      const rank = (row[rankIdx] || '').trim();
      const lastName = (row[lastNameIdx] || '').trim();
      const firstName = (row[firstNameIdx] || '').trim();
      const email = (row[emailIdx] || '').trim();
      const rawCol4 = secondaryEmailIdx >= 0 ? (row[secondaryEmailIdx] || '').trim() : '';
      const secondaryEmail = hasHeader
        ? rawCol4
        : rawCol4.includes('@')
        ? rawCol4
        : '';
      const customText =
        customTextIdx >= 0
          ? (row[customTextIdx] || '').trim()
          : !hasHeader && !rawCol4.includes('@')
          ? rawCol4
          : '';

      if (!lastName && !firstName) continue;

      colleagues.push({
        rowIndex: i + 1,
        rank,
        lastName,
        firstName,
        email,
        secondaryEmail: secondaryEmail || undefined,
        customText,
      });
    }

    res.json({
      colleagues,
      count: colleagues.length,
      spreadsheetId: parsed.spreadsheetId,
      gid: parsed.gid,
    });
  } catch (err: unknown) {
    console.error('Error syncing Google Sheet CSV:', err);
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Αποτυχία συγχρονισμού με το Google Sheets.',
    });
  }
});

type JobStatus = 'pending' | 'done' | 'error' | 'cancelled';

interface RosterJob {
  id: string;
  status: JobStatus;
  attempt: number;
  maxAttempts: number;
  receivedChars: number;
  startedAt: number;
  roster?: Record<string, unknown>;
  error?: string;
}

const rosterJobs = new Map<string, RosterJob>();

function inferDutyType(category: string): 'patrol' | 'office' | 'detail' | 'leave' {
  const norm = normalizeHeader(category);
  if (
    norm.includes('ΑΔΕΙΑ') ||
    norm.includes('ΑΝΑΠΑΥΣ') ||
    norm.includes('ΕΛΕΥΘ') ||
    norm.includes('ΑΣΘΕΝ')
  ) {
    return 'leave';
  }
  if (
    norm.includes('ΑΠΟΣΠΑΣ') ||
    norm.includes('ΔΙΑΘΕΣ') ||
    norm.includes('ΔΙΚΑΣΤ') ||
    norm.includes('ΜΕΤΑΚΙΝ')
  ) {
    return 'detail';
  }
  if (
    norm.includes('ΓΡΑΜΜΑΤ') ||
    norm.includes('ΠΡΟΙΣΤ') ||
    norm.includes('ΦΥΛΑΞ') ||
    norm.includes('ΓΡΑΦ')
  ) {
    return 'office';
  }
  return 'patrol';
}

function cleanupOldJobs() {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [id, job] of rosterJobs.entries()) {
    if (job.startedAt < cutoff) {
      rosterJobs.delete(id);
    }
  }
}

function isJobCancelled(job: RosterJob): boolean {
  return job.status === 'cancelled';
}

async function runRosterParseJob(job: RosterJob, cleanBase64: string) {
  try {
    const ai = getGeminiClient();
    const prompt = `Είσαι σύστημα γραμματείας της Ελληνικής Αστυνομίας (Άμεση Δράση Αττικής).
Αναλύεις σκαναρισμένο PDF ημερήσιας υπηρεσίας ("ΥΠΗΡΕΣΙΑ - ΑΛΛΑΓΗ ΠΕΡΙΠΟΛΙΚΩΝ").
ΚΑΝΟΝΕΣ:
1. Κάποιες σελίδες (συνήθως Σελίδα 1) είναι ΠΕΡΙΣΤΡΑΜΜΕΝΕΣ 90 μοίρες. Διάβασε ΟΛΑ τα ονόματα σε όλες τις σελίδες.
2. Από τη Σελίδα 1 εξήγαγε ΚΑΘΕ άτομο (γραμματεία, φύλαξη, οδηγούς, απόσπαση, άδειες, ημερήσια ανάπαυση, διάθεση κλπ).
3. Από τη Σελίδα 2 (Α/Β/Ε ΚΕΝΤΡΟ), για κάθε σταθμό κράτα σωστά τα ζευγάρια ΟΔ (Οδηγός (ΟΔ)) και ΣΥ (Συνοδηγός (ΣΥ)) με cs, v και pt.
4. ΜΗΝ παραλείψεις κανένα όνομα. Επίστρεψε μόνο έγκυρο JSON.`;

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const modelsToTry: Array<{ model: string; useThinking: boolean; waitMs: number }> = [
      { model: 'gemini-4-hydrogen', useThinking: true, waitMs: 1500 },
      { model: 'gemini-3.1-flash-lite', useThinking: false, waitMs: 2000 },
      { model: 'gemini-4-hydrogen', useThinking: true, waitMs: 0 },
    ];
    job.maxAttempts = modelsToTry.length;

    let responseText = '';
    let lastError: unknown = null;
    const exhaustedModels = new Set<string>();

    for (let attempt = 0; attempt < modelsToTry.length; attempt++) {
      if (isJobCancelled(job)) return;
      const { model, useThinking, waitMs } = modelsToTry[attempt];
      if (exhaustedModels.has(model)) continue;

      job.attempt = attempt + 1;
      job.receivedChars = 0;

      try {
        const abortController = new AbortController();
        const attemptStart = Date.now();
        let lastActivity = Date.now();

        const watchdog = setInterval(() => {
          if (isJobCancelled(job)) {
            abortController.abort();
            return;
          }
          const idleMs = Date.now() - lastActivity;
          const totalMs = Date.now() - attemptStart;
          if (idleMs > 120000 || totalMs > 165000) {
            abortController.abort();
          }
        }, 2000);

        let chunkText = '';
        try {
          const stream = await ai.models.generateContentStream({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'application/pdf',
                    data: cleanBase64,
                  },
                },
                { text: prompt },
              ],
            },
            config: {
              abortSignal: abortController.signal,
              responseMimeType: 'application/json',
              responseSchema: ROSTER_RESPONSE_SCHEMA,
              ...(useThinking
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          });

          for await (const chunk of stream) {
            if (isJobCancelled(job)) {
              abortController.abort();
              return;
            }
            if (chunk.text) {
              chunkText += chunk.text;
              job.receivedChars = chunkText.length;
              lastActivity = Date.now();
            }
          }
        } finally {
          clearInterval(watchdog);
        }

        if (isJobCancelled(job)) return;
        responseText = chunkText.trim();
        if (responseText) break;
      } catch (err: unknown) {
        if (isJobCancelled(job)) return;
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
        if (isQuota) {
          exhaustedModels.add(model);
        }
        const isTransient =
          isQuota ||
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('abort') ||
          msg.includes('Abort') ||
          msg.includes('timeout');

        const hasUntriedFallback = modelsToTry
          .slice(attempt + 1)
          .some((m) => !exhaustedModels.has(m.model));

        if (!isTransient || !hasUntriedFallback) {
          throw err;
        }
        await sleep(waitMs);
      }
    }

    if (isJobCancelled(job)) return;

    if (!responseText) {
      if (lastError) throw lastError;
      job.status = 'error';
      job.error = 'Το μοντέλο AI δεν επέστρεψε δεδομένα από το PDF.';
      return;
    }

    const parsed = JSON.parse(responseText) as {
      department?: string;
      serviceTitle?: string;
      date?: string;
      shiftHours?: string;
      rows?: Array<Record<string, unknown>>;
    };

    const assignmentsWithIds = Array.isArray(parsed.rows)
      ? parsed.rows.map((item, idx) => {
          const rank = String(item.r || '');
          const lastName = String(item.l || '');
          const firstNameAbbrev = String(item.f || '');
          const dutyCategory = String(item.c || '');
          return {
            id: `row-${idx + 1}`,
            page: Number(item.p) || 1,
            rawEntry: `${rank} ${lastName} ${firstNameAbbrev}`.trim(),
            rank,
            lastName,
            firstNameAbbrev,
            dutyCategory,
            dutyType: inferDutyType(dutyCategory),
            center: '',
            dutyLocation: String(item.loc || ''),
            callsign: String(item.cs || ''),
            vehicle: String(item.v || ''),
            role: String(item.rl || ''),
            partner: String(item.pt || ''),
          };
        })
      : [];

    job.roster = {
      department: parsed.department || '',
      serviceTitle: parsed.serviceTitle || '',
      date: parsed.date || '',
      shiftHours: parsed.shiftHours || '',
      totalPatrolStaff: null,
      totalStations: null,
      assignments: assignmentsWithIds,
    };
    job.status = 'done';
  } catch (err: unknown) {
    if (isJobCancelled(job)) return;
    console.error('Error parsing roster PDF:', err);
    const rawMsg = err instanceof Error ? err.message : 'Σφάλμα κατά την ανάλυση του PDF.';
    job.error =
      rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED')
        ? 'Εξαντλήθηκε το ημερήσιο δωρεάν όριο αιτημάτων (429) του Gemini API. Αναβαθμίστε το API key με χρέωση στο Settings > Secrets ή δοκιμάστε αργότερα.'
        : rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('high demand')
        ? 'Η υπηρεσία ανάλυσης PDF έχει προσωρινά αυξημένο φόρτο (503). Δοκιμάστε ξανά σε λίγα δευτερόλεπτα.'
        : rawMsg.includes('abort') || rawMsg.includes('Abort')
        ? 'Η ανάλυση του PDF ξεπέρασε το χρονικό όριο. Δοκιμάστε ξανά.'
        : rawMsg;
    job.status = 'error';
  }
}

app.post('/api/roster/parse', (req: Request, res: Response) => {
  const { pdfBase64 } = req.body as { pdfBase64?: string };
  if (!pdfBase64 || typeof pdfBase64 !== 'string') {
    res.status(400).json({ error: 'Δεν εστάλη έγκυρο αρχείο PDF.' });
    return;
  }

  cleanupOldJobs();
  const cleanBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
  const jobId = crypto.randomUUID();
  const job: RosterJob = {
    id: jobId,
    status: 'pending',
    attempt: 1,
    maxAttempts: 5,
    receivedChars: 0,
    startedAt: Date.now(),
  };
  rosterJobs.set(jobId, job);

  void runRosterParseJob(job, cleanBase64);
  res.status(202).json({ jobId });
});

app.get('/api/roster/jobs/:jobId', (req: Request, res: Response) => {
  const job = rosterJobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Η εργασία ανάλυσης δεν βρέθηκε ή έληξε.' });
    return;
  }

  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - job.startedAt) / 1000));
  res.json({
    jobId: job.id,
    status: job.status,
    attempt: job.attempt,
    maxAttempts: job.maxAttempts,
    receivedChars: job.receivedChars,
    elapsedSeconds,
    roster: job.status === 'done' ? job.roster : undefined,
    error: job.status === 'error' ? job.error : undefined,
  });
});

app.delete('/api/roster/jobs/:jobId', (req: Request, res: Response) => {
  const job = rosterJobs.get(req.params.jobId);
  if (job) {
    job.status = 'cancelled';
  }
  res.json({ ok: true });
});

async function startServer() {
  const httpServer = http.createServer(app);
  const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
  if (!enableHmr) {
    process.env.DISABLE_HMR = 'true';
  }

  if (process.env.NODE_ENV !== 'production') {
    if (!enableHmr) {
      app.get('/@vite/client', (_req: Request, res: Response) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export function createHotContext() {
  return {
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
    data: {},
  };
}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
`);
      });
    }

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? { server: httpServer } : false,
        watch: enableHmr ? undefined : null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
