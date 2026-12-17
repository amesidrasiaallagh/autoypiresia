import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Search,
  Send,
  Upload,
} from 'lucide-react';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
} from './lib/workspaceAuth';
import { findBestColleagueMatch } from './lib/rosterMatcher';
import {
  DEFAULT_EMAIL_TEMPLATE,
  EmailTemplateConfig,
  renderEmailForEntry,
  resolveAssignmentPartners,
  sendGmailMessage,
} from './lib/gmailService';
import { fetchGoogleSheetColleaguesDirect } from './lib/sheetCsvClient';
import { DEFAULT_COLLEAGUES } from './data/defaultColleagues';
import {
  MatchedRosterEntry,
  ParsedRoster,
  RosterAssignment,
  SheetColleague,
} from './types';
import { EmailPreviewModal } from './components/EmailPreviewModal';
import { OcrProgress, parseRosterPdfWithOcr } from './lib/pdfRosterOcr';

type ListFilter = 'all' | 'external' | 'internal' | 'rest' | 'leaves_other' | 'not_found';

const LIST_FILTER_LABELS: Record<ListFilter, string> = {
  all: 'Όλοι',
  external: 'Εξωτερική Υπηρεσία',
  internal: 'Εσωτερική Υπηρεσία',
  rest: 'Ημερήσια Ανάπαυση',
  leaves_other: 'Άδειες & Λοιποί',
  not_found: 'Δεν βρέθηκαν',
};

type EmailTargetMode = 'both' | 'primary' | 'secondary';

interface UnifiedRow {
  rowKey: string;
  colleague: SheetColleague | null;
  assignment: RosterAssignment | null;
  matchStatus: 'matched_with_email' | 'matched_no_email' | 'sheet_only' | 'pdf_only';
  selected: boolean;
  usePrimaryEmail: boolean;
  useSecondaryEmail: boolean;
  sendStatus: 'idle' | 'sending' | 'sent' | 'error';
  sendError?: string;
}

function isValidEmailAddress(email?: string | null): email is string {
  return Boolean(email && email.trim().includes('@'));
}

function getRowAvailableEmails(colleague: SheetColleague | null): {
  primary: string;
  secondary: string;
} {
  const primary = isValidEmailAddress(colleague?.email) ? colleague!.email.trim() : '';
  const secondary = isValidEmailAddress(colleague?.secondaryEmail)
    ? colleague!.secondaryEmail!.trim()
    : '';
  return { primary, secondary };
}

function getRowTargetEmails(
  row: Pick<UnifiedRow, 'colleague' | 'usePrimaryEmail' | 'useSecondaryEmail'>
): string[] {
  const { primary, secondary } = getRowAvailableEmails(row.colleague);
  const targets: string[] = [];
  if (primary && row.usePrimaryEmail) targets.push(primary);
  if (
    secondary &&
    row.useSecondaryEmail &&
    !targets.some((e) => e.toLowerCase() === secondary.toLowerCase())
  ) {
    targets.push(secondary);
  }
  return targets;
}

const COLLEAGUES_STORAGE_KEY = 'ypiresia_colleagues_v1';
const LIVE_SHEET_URL_STORAGE_KEY = 'ypiresia_live_sheet_url_v1';
const DEFAULT_LIVE_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1DFnSLos0rCEHqeQZ8q9x__th1pv1MBFAAZr7_9rDGPI/edit?gid=0#gid=0';
const TEMPLATE_STORAGE_KEY = 'ypiresia_email_template_v2';
const PDF_CACHE_STORAGE_KEY = 'ypiresia_pdf_cache_v11';
const SHIFT_HOURS_PRESETS = ['05:30-13:00', '13:00-21:00', '21:00-05:30'] as const;

function normalizeGreekUpper(text: string): string {
  return (text || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC');
}

function isDailyRestAssignment(assignment: RosterAssignment | null): boolean {
  if (!assignment) return false;
  return normalizeGreekUpper(assignment.dutyCategory).includes('ΑΝΑΠΑΥΣ');
}

function isExternalAssignment(assignment: RosterAssignment | null): boolean {
  if (!assignment) return false;
  if (isDailyRestAssignment(assignment)) return false;
  if (assignment.dutyType === 'patrol') return true;
  const norm = normalizeGreekUpper(assignment.dutyCategory);
  return (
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
  );
}

function isLeavesOtherAssignment(assignment: RosterAssignment | null): boolean {
  if (!assignment) return false;
  if (isDailyRestAssignment(assignment) || isExternalAssignment(assignment)) return false;
  if (assignment.dutyType === 'leave' || assignment.dutyType === 'detail') return true;
  const norm = normalizeGreekUpper(assignment.dutyCategory);
  return (
    norm.includes('ΑΔΕΙΑ') ||
    norm.includes('ΕΛΕΥΘ') ||
    norm.includes('ΑΣΘΕΝ') ||
    norm.includes('ΔΙΑΘΕΣ') ||
    norm.includes('ΔΙΑΓΡΑΦ') ||
    norm.includes('ΔΙΚΑΣΤ') ||
    norm.includes('ΣΕΜΙΝΑΡ') ||
    norm.includes('ΕΚΠΑΙΔ') ||
    norm.includes('ΕΞΕΤΑΣ') ||
    norm.includes('ΑΠΟΣΠΑΣ') ||
    norm.includes('ΜΕΤΑΚΙΝ')
  );
}

function isInternalAssignment(assignment: RosterAssignment | null): boolean {
  if (!assignment) return false;
  if (
    isDailyRestAssignment(assignment) ||
    isExternalAssignment(assignment) ||
    isLeavesOtherAssignment(assignment)
  ) {
    return false;
  }
  return true;
}

function inferDutyTypeFromCategory(category: string): RosterAssignment['dutyType'] {
  const norm = normalizeGreekUpper(category);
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
    norm.includes('ΔΙΑΘΕΣ') ||
    norm.includes('ΔΙΚΑΣΤ') ||
    norm.includes('ΣΕΜΙΝΑΡ') ||
    norm.includes('ΕΚΠΑΙΔ')
  ) {
    return 'detail';
  }
  return 'office';
}

async function hashBlobSha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatIsoToGreekDate(iso: string): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
}

function parseGreekDateToIso(greekDate: string): string | null {
  const m = (greekDate || '').trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = m[2].padStart(2, '0');
  const year = m[3];
  return `${year}-${month}-${day}`;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toMatchedEntry(row: UnifiedRow): MatchedRosterEntry | null {
  if (!row.assignment) return null;
  return {
    assignment: row.assignment,
    colleague: row.colleague,
    matchStatus:
      row.matchStatus === 'matched_with_email'
        ? 'matched_with_email'
        : row.matchStatus === 'matched_no_email'
        ? 'matched_no_email'
        : 'not_in_sheet',
    matchConfidence: row.colleague ? 'exact' : 'none',
    selected: row.selected,
    sendStatus: row.sendStatus,
    sendError: row.sendError,
  };
}

export default function App() {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Colleagues preloaded from the exact provided CSV + saved inline/live-synced state
  const [colleagues, setColleagues] = useState<SheetColleague[]>(() => {
    try {
      const saved = localStorage.getItem(COLLEAGUES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as SheetColleague[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return DEFAULT_COLLEAGUES;
  });

  // Live Google Sheets CSV sync (preconfigured to user sheet, overridable in localStorage)
  const [savedSheetUrl, setSavedSheetUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(LIVE_SHEET_URL_STORAGE_KEY) || DEFAULT_LIVE_SHEET_URL;
    } catch {
      return DEFAULT_LIVE_SHEET_URL;
    }
  });
  const [sheetUrlInput, setSheetUrlInput] = useState<string>(() => {
    try {
      return localStorage.getItem(LIVE_SHEET_URL_STORAGE_KEY) || DEFAULT_LIVE_SHEET_URL;
    } catch {
      return DEFAULT_LIVE_SHEET_URL;
    }
  });
  const [showSheetSetup, setShowSheetSetup] = useState<boolean>(false);
  const [isSyncingSheet, setIsSyncingSheet] = useState<boolean>(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [lastSyncedTime, setLastSyncedTime] = useState<string>('');
  const lastSyncAttemptRef = useRef<number>(0);

  // Date, Shift Hours & PDF state
  const [selectedDateIso, setSelectedDateIso] = useState<string>(getTodayIso);
  const [selectedDateText, setSelectedDateText] = useState<string>(() =>
    formatIsoToGreekDate(getTodayIso())
  );
  const [selectedShiftHours, setSelectedShiftHours] = useState<string>('05:30-13:00');
  const shiftHoursManuallySetRef = useRef<boolean>(false);
  const datePickerRef = useRef<HTMLInputElement | null>(null);

  const [pdfFileName, setPdfFileName] = useState<string>('');
  const [isParsingPdf, setIsParsingPdf] = useState<boolean>(false);
  const [parseProgress, setParseProgress] = useState<OcrProgress | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [parsedRoster, setParsedRoster] = useState<ParsedRoster | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastPdfRef = useRef<{ blob: Blob; name: string } | null>(null);
  const parseAbortRef = useRef<AbortController | null>(null);

  // Unified Colleague List state
  const [rows, setRows] = useState<UnifiedRow[]>([]);
  const [emailTargetMode, setEmailTargetMode] = useState<EmailTargetMode>('both');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [listFilter, setListFilter] = useState<ListFilter>('all');
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    shiftHours: string;
    dutyCategory: string;
    dutyLocation: string;
    center: string;
    callsign: string;
    vehicle: string;
    role: string;
    partner: string;
  } | null>(null);
  const [editingHoursRowKey, setEditingHoursRowKey] = useState<string | null>(null);
  const [hoursDraft, setHoursDraft] = useState<string>('');

  // Email template & modals
  const [emailTemplate] = useState<EmailTemplateConfig>(() => {
    try {
      const saved = localStorage.getItem(TEMPLATE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as EmailTemplateConfig;
        return {
          ...parsed,
          subjectTemplate: (parsed.subjectTemplate || '').replace(
            /\{(?:ΣΥΝΕΡΓΑΤΗΣ|ΣΥΝΟΔΟΣ)\}/g,
            '{ΠΛΗΡΩΜΑ}'
          ),
          bodyTemplate: (parsed.bodyTemplate || '')
            .replace(
              /^[ \t]*•[ \t]*(?:Συνεργάτης|Συνοδός):[ \t]*\{(?:ΣΥΝΕΡΓΑΤΗΣ|ΣΥΝΟΔΟΣ)\}[ \t]*$/gm,
              '{ΠΛΗΡΩΜΑ}'
            )
            .replace(/\{ΣΥΝΕΡΓΑΤΗΣ\}/g, '{ΣΥΝΟΔΟΣ}'),
        };
      }
    } catch {
      // ignore
    }
    return DEFAULT_EMAIL_TEMPLATE;
  });
  const [previewEntry, setPreviewEntry] = useState<MatchedRosterEntry | null>(null);
  const [isSendingEmails, setIsSendingEmails] = useState<boolean>(false);
  const [sendFeedback, setSendFeedback] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  const colleaguesRef = useRef<SheetColleague[]>(colleagues);
  const editedAssignmentsRef = useRef<Map<string, RosterAssignment>>(new Map());
  const prevParsedRosterRef = useRef<ParsedRoster | null>(null);

  useEffect(() => {
    colleaguesRef.current = colleagues;
    try {
      localStorage.setItem(COLLEAGUES_STORAGE_KEY, JSON.stringify(colleagues));
    } catch {
      // ignore
    }
  }, [colleagues]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (_authedUser, token) => {
        setAccessToken(token);
      },
      () => {
        setAccessToken(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const syncFromGoogleSheet = async (
    targetUrl: string,
    options: { silent?: boolean; persistOnSuccess?: boolean } = {}
  ) => {
    const cleanUrl = targetUrl.trim();
    if (!cleanUrl) {
      setSheetError('Επικολλήστε τον σύνδεσμο του Google Sheet.');
      return;
    }

    lastSyncAttemptRef.current = Date.now();
    setIsSyncingSheet(true);
    setSheetError(null);

    try {
      let loadedColleagues: SheetColleague[] | null = null;
      try {
        const res = await fetch('/api/sheets/csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: cleanUrl }),
        });

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('application/json')) {
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || `Σφάλμα συγχρονισμού (${res.status})`);
          }
          if (Array.isArray(data.colleagues)) {
            loadedColleagues = data.colleagues as SheetColleague[];
          }
        } else if (res.status !== 404 && res.status !== 405) {
          throw new Error(`Σφάλμα συγχρονισμού (${res.status})`);
        }
      } catch (apiErr: unknown) {
        // Re-throw explicit API errors (e.g. 400 invalid URL or 403 permission error)
        if (
          apiErr instanceof Error &&
          (apiErr.message.includes('Google Sheet') ||
            apiErr.message.includes('Υπολογιστικό Φύλλο') ||
            apiErr.message.includes('Σφάλμα συγχρονισμού'))
        ) {
          throw apiErr;
        }
      }

      // Static hosting fallback (e.g. GitHub Pages where /api/* does not exist)
      if (!loadedColleagues) {
        loadedColleagues = await fetchGoogleSheetColleaguesDirect(cleanUrl);
      }

      if (Array.isArray(loadedColleagues)) {
        const hasColleaguesChanged =
          JSON.stringify(loadedColleagues) !== JSON.stringify(colleaguesRef.current);
        if (hasColleaguesChanged) {
          setColleagues(loadedColleagues);
        }
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        setLastSyncedTime(`${hh}:${mm}`);

        if (options.persistOnSuccess !== false) {
          setSavedSheetUrl(cleanUrl);
          setSheetUrlInput(cleanUrl);
          setShowSheetSetup(false);
          try {
            localStorage.setItem(LIVE_SHEET_URL_STORAGE_KEY, cleanUrl);
          } catch {
            // ignore
          }
        }

        if (!options.silent) {
          setSendFeedback({
            text: `Συγχρονίστηκαν ${loadedColleagues.length} συνάδελφοι από το Google Sheet.`,
          });
        }
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Αποτυχία φόρτωσης από το Google Sheets.';
      setSheetError(msg);
      if (options.persistOnSuccess) {
        setShowSheetSetup(true);
      }
    } finally {
      setIsSyncingSheet(false);
    }
  };

  // Automatic live sync on open, tab switch, window focus, and every 15s while open
  useEffect(() => {
    if (!savedSheetUrl) return;
    void syncFromGoogleSheet(savedSheetUrl, { silent: true, persistOnSuccess: false });

    const triggerSyncIfDue = () => {
      if (Date.now() - lastSyncAttemptRef.current > 2500) {
        void syncFromGoogleSheet(savedSheetUrl, { silent: true, persistOnSuccess: false });
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerSyncIfDue();
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        triggerSyncIfDue();
      }
    }, 15000);

    window.addEventListener('focus', triggerSyncIfDue);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', triggerSyncIfDue);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [savedSheetUrl]);

  const effectiveRoster = useMemo<ParsedRoster>(() => {
    const validIso = parseGreekDateToIso(selectedDateText);
    const displayDate = validIso
      ? formatIsoToGreekDate(validIso)
      : formatIsoToGreekDate(selectedDateIso) || parsedRoster?.date || '';
    return {
      department: parsedRoster?.department || "Δ/ΝΣΗ ΑΜΕΣΗΣ ΔΡΑΣΗΣ ΑΤΤΙΚΗΣ",
      serviceTitle: parsedRoster?.serviceTitle || 'ΥΠΗΡΕΣΙΑ - ΑΛΛΑΓΗ ΠΕΡΙΠΟΛΙΚΩΝ',
      date: displayDate,
      shiftHours: selectedShiftHours.trim(),
      totalPatrolStaff: parsedRoster?.totalPatrolStaff ?? null,
      totalStations: parsedRoster?.totalStations ?? null,
      assignments: parsedRoster?.assignments || [],
    };
  }, [parsedRoster, selectedDateIso, selectedDateText, selectedShiftHours]);

  // Build unified vertical colleague list strictly from Excel/Google Sheet colleagues
  useEffect(() => {
    const rosterChanged = prevParsedRosterRef.current !== parsedRoster;
    prevParsedRosterRef.current = parsedRoster;
    if (rosterChanged) {
      editedAssignmentsRef.current.clear();
    }

    const assignments = parsedRoster?.assignments || [];
    const matchedAssignmentBySheetRow = new Map<number, RosterAssignment>();

    for (const assignment of assignments) {
      const { colleague } = findBestColleagueMatch(assignment, colleagues);
      if (colleague && !matchedAssignmentBySheetRow.has(colleague.rowIndex)) {
        matchedAssignmentBySheetRow.set(colleague.rowIndex, assignment);
      }
    }

    setRows((prev) => {
      const prevStateMap = new Map(prev.map((r) => [r.rowKey, r]));
      const nextRows: UnifiedRow[] = [];

      for (const colleague of colleagues) {
        const rowKey = `sheet-${colleague.rowIndex}`;
        const prevRow = prevStateMap.get(rowKey);
        const editedAssignment = !rosterChanged
          ? editedAssignmentsRef.current.get(rowKey)
          : undefined;
        const assignment =
          editedAssignment ||
          (!rosterChanged && prevRow?.assignment?.id.startsWith('manual-')
            ? prevRow.assignment
            : matchedAssignmentBySheetRow.get(colleague.rowIndex) || null);
        const { primary, secondary } = getRowAvailableEmails(colleague);

        const prevPrimary = prevRow?.colleague?.email?.trim() || '';
        const prevSecondary = prevRow?.colleague?.secondaryEmail?.trim() || '';

        const usePrimaryEmail =
          prevRow && prevPrimary === primary
            ? prevRow.usePrimaryEmail
            : emailTargetMode !== 'secondary' && Boolean(primary);
        const useSecondaryEmail =
          prevRow && prevSecondary === secondary
            ? prevRow.useSecondaryEmail
            : emailTargetMode !== 'primary' && Boolean(secondary);

        const hasTargetEmail =
          getRowTargetEmails({ colleague, usePrimaryEmail, useSecondaryEmail }).length > 0;

        let matchStatus: UnifiedRow['matchStatus'] = 'sheet_only';
        if (assignment) {
          matchStatus = hasTargetEmail ? 'matched_with_email' : 'matched_no_email';
        }

        const autoSelected = Boolean(assignment && hasTargetEmail);
        const preservedStatus: UnifiedRow['sendStatus'] = rosterChanged
          ? 'idle'
          : prevRow?.sendStatus === 'sent' ||
            prevRow?.sendStatus === 'error' ||
            prevRow?.sendStatus === 'sending'
          ? prevRow.sendStatus
          : 'idle';

        nextRows.push({
          rowKey,
          colleague,
          assignment,
          matchStatus,
          selected:
            preservedStatus === 'sent'
              ? false
              : !hasTargetEmail
              ? false
              : !rosterChanged &&
                prevRow &&
                prevRow.assignment?.id === assignment?.id &&
                prevRow.matchStatus === 'matched_with_email'
              ? prevRow.selected
              : autoSelected,
          usePrimaryEmail,
          useSecondaryEmail,
          sendStatus: preservedStatus,
          sendError: preservedStatus === 'error' ? prevRow?.sendError : undefined,
        });
      }

      return nextRows;
    });
  }, [colleagues, parsedRoster, emailTargetMode]);

  const cancelPdfParsing = () => {
    if (parseAbortRef.current) {
      parseAbortRef.current.abort();
      parseAbortRef.current = null;
    }
    setIsParsingPdf(false);
    setParseProgress(null);
  };

  const parsePdfBlob = async (blob: Blob, name: string) => {
    if (parseAbortRef.current) {
      parseAbortRef.current.abort();
    }
    const controller = new AbortController();
    parseAbortRef.current = controller;

    lastPdfRef.current = { blob, name };
    shiftHoursManuallySetRef.current = false;
    setIsParsingPdf(true);
    setParseProgress({
      phase: 'Προετοιμασία ανάγνωσης...',
      pageIndex: 0,
      totalPages: 1,
      doneJobs: 0,
      totalJobs: 1,
      elapsedSeconds: 0,
    });
    setPdfError(null);
    setSendFeedback(null);
    setPdfFileName(name);

    try {
      let pdfHash = '';
      try {
        pdfHash = await hashBlobSha256(blob);
        const rawCache = localStorage.getItem(PDF_CACHE_STORAGE_KEY);
        if (rawCache && pdfHash) {
          const cacheMap = JSON.parse(rawCache) as Record<string, ParsedRoster>;
          const cachedRoster = cacheMap[pdfHash];
          if (cachedRoster && Array.isArray(cachedRoster.assignments)) {
            setParsedRoster(cachedRoster);
            const parsedIso = parseGreekDateToIso(cachedRoster.date);
            if (parsedIso) {
              setSelectedDateIso(parsedIso);
              setSelectedDateText(formatIsoToGreekDate(parsedIso));
            }
            if (cachedRoster.shiftHours) {
              setSelectedShiftHours(cachedRoster.shiftHours);
            }
            return;
          }
        }
      } catch {
        // ignore cache errors
      }

      const roster = await parseRosterPdfWithOcr(blob, colleagues, {
        signal: controller.signal,
        onProgress: (prog) => {
          if (!controller.signal.aborted) {
            setParseProgress(prog);
          }
        },
      });

      if (controller.signal.aborted) return;

      setParsedRoster(roster);
      const parsedIso = parseGreekDateToIso(roster.date);
      if (parsedIso) {
        setSelectedDateIso(parsedIso);
        setSelectedDateText(formatIsoToGreekDate(parsedIso));
      }
      if (!shiftHoursManuallySetRef.current && roster.shiftHours) {
        setSelectedShiftHours(roster.shiftHours);
      }

      if (pdfHash) {
        try {
          const rawCache = localStorage.getItem(PDF_CACHE_STORAGE_KEY);
          const cacheMap = rawCache
            ? (JSON.parse(rawCache) as Record<string, ParsedRoster>)
            : {};
          const keys = Object.keys(cacheMap);
          if (keys.length >= 3) {
            delete cacheMap[keys[0]];
          }
          cacheMap[pdfHash] = roster;
          localStorage.setItem(PDF_CACHE_STORAGE_KEY, JSON.stringify(cacheMap));
        } catch {
          // ignore storage quota
        }
      }
    } catch (err: unknown) {
      if (!controller.signal.aborted) {
        const message =
          err instanceof Error ? err.message : 'Αποτυχία ανάλυσης του αρχείου PDF.';
        setPdfError(message);
      }
    } finally {
      if (parseAbortRef.current === controller) {
        parseAbortRef.current = null;
      }
      setIsParsingPdf(false);
      setParseProgress(null);
    }
  };

  const handlePdfFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setPdfError('Παρακαλώ επιλέξτε έγκυρο αρχείο PDF.');
      return;
    }
    await parsePdfBlob(file, file.name);
    e.target.value = '';
  };

  const handleDropPdf = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setPdfError('Παρακαλώ αποθέστε έγκυρο αρχείο PDF.');
      return;
    }
    await parsePdfBlob(file, file.name);
  };

  const toggleRowSelection = (rowKey: string) => {
    setRows((prev) =>
      prev.map((r) =>
        r.rowKey === rowKey && r.assignment && getRowTargetEmails(r).length > 0
          ? { ...r, selected: !r.selected }
          : r
      )
    );
  };

  const toggleRowEmailSlot = (rowKey: string, slot: 'primary' | 'secondary') => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r;
        const { primary, secondary } = getRowAvailableEmails(r.colleague);
        const nextUsePrimary =
          slot === 'primary' ? Boolean(primary) && !r.usePrimaryEmail : r.usePrimaryEmail;
        const nextUseSecondary =
          slot === 'secondary' ? Boolean(secondary) && !r.useSecondaryEmail : r.useSecondaryEmail;
        const hasTarget =
          getRowTargetEmails({
            colleague: r.colleague,
            usePrimaryEmail: nextUsePrimary,
            useSecondaryEmail: nextUseSecondary,
          }).length > 0;
        const nextMatchStatus: UnifiedRow['matchStatus'] = r.assignment
          ? hasTarget
            ? 'matched_with_email'
            : 'matched_no_email'
          : 'sheet_only';
        return {
          ...r,
          usePrimaryEmail: nextUsePrimary,
          useSecondaryEmail: nextUseSecondary,
          matchStatus: nextMatchStatus,
          selected: !hasTarget
            ? false
            : r.sendStatus === 'sent'
            ? false
            : r.matchStatus === 'matched_no_email' && Boolean(r.assignment)
            ? true
            : r.selected,
        };
      })
    );
  };

  const applyEmailTargetMode = (mode: EmailTargetMode) => {
    setEmailTargetMode(mode);
    setRows((prev) =>
      prev.map((r) => {
        const { primary, secondary } = getRowAvailableEmails(r.colleague);
        const nextUsePrimary = mode !== 'secondary' && Boolean(primary);
        const nextUseSecondary = mode !== 'primary' && Boolean(secondary);
        const hasTarget =
          getRowTargetEmails({
            colleague: r.colleague,
            usePrimaryEmail: nextUsePrimary,
            useSecondaryEmail: nextUseSecondary,
          }).length > 0;
        const nextMatchStatus: UnifiedRow['matchStatus'] = r.assignment
          ? hasTarget
            ? 'matched_with_email'
            : 'matched_no_email'
          : 'sheet_only';
        return {
          ...r,
          usePrimaryEmail: nextUsePrimary,
          useSecondaryEmail: nextUseSecondary,
          matchStatus: nextMatchStatus,
          selected: !hasTarget
            ? false
            : r.sendStatus === 'sent'
            ? false
            : r.matchStatus === 'matched_no_email' && Boolean(r.assignment)
            ? true
            : r.selected,
        };
      })
    );
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return rows.filter((row) => {
      if (listFilter === 'external' && !isExternalAssignment(row.assignment)) return false;
      if (listFilter === 'internal' && !isInternalAssignment(row.assignment)) return false;
      if (listFilter === 'rest' && !isDailyRestAssignment(row.assignment)) return false;
      if (listFilter === 'leaves_other' && !isLeavesOtherAssignment(row.assignment)) return false;
      if (listFilter === 'not_found' && Boolean(row.assignment)) return false;

      if (!q) return true;
      const fields = [
        row.colleague?.lastName,
        row.colleague?.firstName,
        row.colleague?.rank,
        row.colleague?.email,
        row.colleague?.secondaryEmail,
        row.assignment?.lastName,
        row.assignment?.firstNameAbbrev,
        row.assignment?.dutyLocation,
        row.assignment?.dutyCategory,
        row.assignment?.callsign,
        row.assignment?.vehicle,
        row.assignment?.shiftHours,
        row.assignment?.customSubject,
        row.assignment?.customBody,
      ];
      return fields.some((f) => (f || '').toUpperCase().includes(q));
    });
  }, [rows, searchQuery, listFilter]);

  const visibleSelectableReadyRows = useMemo(
    () =>
      filteredRows.filter(
        (r) =>
          r.matchStatus === 'matched_with_email' &&
          r.sendStatus !== 'sent'
      ),
    [filteredRows]
  );

  const visibleSelectedReadyRows = useMemo(
    () =>
      filteredRows.filter(
        (r) => r.selected && r.assignment && getRowTargetEmails(r).length > 0
      ),
    [filteredRows]
  );

  const selectAllReady = () => {
    const visibleKeys = new Set(filteredRows.map((r) => r.rowKey));
    setRows((prev) =>
      prev.map((r) =>
        visibleKeys.has(r.rowKey) &&
        r.matchStatus === 'matched_with_email' &&
        r.sendStatus !== 'sent'
          ? { ...r, selected: true }
          : r
      )
    );
  };

  const clearSelection = () => {
    const visibleKeys = new Set(filteredRows.map((r) => r.rowKey));
    setRows((prev) =>
      prev.map((r) => (visibleKeys.has(r.rowKey) ? { ...r, selected: false } : r))
    );
  };

  const saveRowShiftHours = (rowKey: string, rawHours: string) => {
    const clean = rawHours.trim();
    const globalHours = effectiveRoster.shiftHours.trim();
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey || !r.assignment) return r;
        const nextShiftHours =
          clean === globalHours && r.assignment.shiftHours === undefined ? undefined : clean;
        const nextAssignment: RosterAssignment = {
          ...r.assignment,
          shiftHours: nextShiftHours,
        };
        editedAssignmentsRef.current.set(rowKey, nextAssignment);
        return {
          ...r,
          assignment: nextAssignment,
        };
      })
    );
    setEditingHoursRowKey(null);
  };

  const startEditingRow = (row: UnifiedRow) => {
    setEditingHoursRowKey(null);
    setEditingRowKey(row.rowKey);
    setEditDraft({
      shiftHours: row.assignment?.shiftHours ?? effectiveRoster.shiftHours ?? '',
      dutyCategory: row.assignment?.dutyCategory || 'ΤΟΜΕΑΣ',
      dutyLocation: row.assignment?.dutyLocation || '',
      center: row.assignment?.center || 'Α ΚΕΝΤΡΟ',
      callsign: row.assignment?.callsign || '',
      vehicle: row.assignment?.vehicle || '',
      role: row.assignment?.role || 'Οδηγός (ΟΔ)',
      partner: row.assignment?.partner || '',
    });
  };

  const cancelEditingRow = () => {
    setEditingRowKey(null);
    setEditDraft(null);
  };

  const saveEditingRow = (row: UnifiedRow) => {
    if (!editDraft) return;
    const baseAssignment: RosterAssignment = row.assignment || {
      id: `manual-${row.rowKey}`,
      page: 1,
      rawEntry: row.colleague
        ? `${row.colleague.rank} ${row.colleague.lastName} ${row.colleague.firstName}`.trim()
        : '',
      rank: row.colleague?.rank || '',
      lastName: row.colleague?.lastName || '',
      firstNameAbbrev: row.colleague?.firstName || '',
      dutyCategory: 'ΤΟΜΕΑΣ',
      dutyType: 'patrol',
      center: '',
      dutyLocation: '',
      callsign: '',
      vehicle: '',
      role: '',
      partner: '',
    };

    const nextCategory = editDraft.dutyCategory.trim() || 'ΤΟΜΕΑΣ';
    const nextHours = editDraft.shiftHours.trim();
    const globalHours = effectiveRoster.shiftHours.trim();

    const nextPartner = editDraft.partner.trim();
    const partnerEdited = nextPartner !== (baseAssignment.partner || '').trim();

    const updatedAssignment: RosterAssignment = {
      ...baseAssignment,
      dutyCategory: nextCategory,
      dutyType: inferDutyTypeFromCategory(nextCategory),
      dutyLocation: editDraft.dutyLocation.trim(),
      center: editDraft.center.trim(),
      callsign: editDraft.callsign.trim(),
      vehicle: editDraft.vehicle.trim(),
      role: editDraft.role.trim(),
      partner: nextPartner,
      partners: partnerEdited ? undefined : baseAssignment.partners,
      shiftHours:
        nextHours === globalHours && row.assignment?.shiftHours === undefined
          ? undefined
          : nextHours,
    };

    const hasValidEmail = getRowTargetEmails(row).length > 0;
    editedAssignmentsRef.current.set(row.rowKey, updatedAssignment);
    setRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== row.rowKey) return r;
        const nextMatchStatus: UnifiedRow['matchStatus'] = r.colleague
          ? hasValidEmail
            ? 'matched_with_email'
            : 'matched_no_email'
          : 'pdf_only';
        return {
          ...r,
          assignment: updatedAssignment,
          matchStatus: nextMatchStatus,
          selected: r.assignment ? r.selected : hasValidEmail,
        };
      })
    );
    setEditingRowKey(null);
    setEditDraft(null);
  };

  const saveCustomEmailForAssignment = (
    assignmentId: string,
    customSubject: string,
    customBody: string
  ) => {
    const cleanSubj = customSubject.trim();
    const cleanBody = customBody.trim();
    setRows((prev) =>
      prev.map((r) => {
        if (r.assignment?.id !== assignmentId) return r;
        const nextAssignment: RosterAssignment = {
          ...r.assignment,
          customSubject: cleanSubj || undefined,
          customBody: cleanBody || undefined,
        };
        editedAssignmentsRef.current.set(r.rowKey, nextAssignment);
        return {
          ...r,
          assignment: nextAssignment,
        };
      })
    );
    setPreviewEntry((prev) =>
      prev && prev.assignment.id === assignmentId
        ? {
            ...prev,
            assignment: {
              ...prev.assignment,
              customSubject: cleanSubj || undefined,
              customBody: cleanBody || undefined,
            },
          }
        : prev
    );
  };

  const executeSendEmails = async (targetRows: UnifiedRow[]) => {
    if (!targetRows.length || !effectiveRoster || isSendingEmails) return;
    setAuthError(null);
    setIsSendingEmails(true);
    setSendFeedback(null);

    // Always validate token expiration via getAccessToken() rather than trusting stale React state
    let token = getAccessToken();
    if (!token) {
      if (accessToken) {
        setAccessToken(null);
      }
      try {
        const result = await googleSignIn();
        token = result.accessToken;
        setAccessToken(token);
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Αποτυχία εξουσιοδότησης Gmail.';
        setAuthError(msg);
        setIsSendingEmails(false);
        return;
      }
    }

    const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    let successCount = 0;
    let failCount = 0;
    let lastErrorMsg = '';
    let refreshedSessionOnce = false;

    for (let idx = 0; idx < targetRows.length; idx++) {
      const target = targetRows[idx];
      const targetEmails = getRowTargetEmails(target);
      const toEmail = targetEmails.join(', ');
      const entry = toMatchedEntry(target);
      if (!toEmail || !entry) continue;

      if (idx > 0) {
        await waitMs(120);
      }

      setRows((prev) =>
        prev.map((r) =>
          r.rowKey === target.rowKey
            ? { ...r, sendStatus: 'sending', sendError: undefined }
            : r
        )
      );

      const { subject, body } = renderEmailForEntry(
        emailTemplate,
        effectiveRoster,
        entry
      );

      let sentOk = false;
      let errMsg = '';
      let sessionFatal = false;

      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await sendGmailMessage(token, toEmail, subject, body);
          sentOk = true;
          break;
        } catch (err: unknown) {
          errMsg = err instanceof Error ? err.message : 'Σφάλμα αποστολής';
          if (errMsg.includes('συνεδρία')) {
            if (!refreshedSessionOnce) {
              refreshedSessionOnce = true;
              clearAccessToken();
              setAccessToken(null);
              try {
                const refreshed = await googleSignIn();
                token = refreshed.accessToken;
                setAccessToken(token);
                continue;
              } catch (reauthErr: unknown) {
                errMsg =
                  reauthErr instanceof Error
                    ? reauthErr.message
                    : 'Η συνεδρία Google έληξε. Συνδεθείτε ξανά.';
                sessionFatal = true;
                break;
              }
            }
            clearAccessToken();
            setAccessToken(null);
            sessionFatal = true;
            break;
          }
          if (attempt === 0) {
            await waitMs(600);
          }
        }
      }

      if (sentOk) {
        successCount += 1;
        setRows((prev) =>
          prev.map((r) =>
            r.rowKey === target.rowKey
              ? { ...r, sendStatus: 'sent', selected: false, sendError: undefined }
              : r
          )
        );
      } else {
        failCount += 1;
        lastErrorMsg = errMsg;
        setRows((prev) =>
          prev.map((r) =>
            r.rowKey === target.rowKey
              ? { ...r, sendStatus: 'error', sendError: errMsg }
              : r
          )
        );
        if (sessionFatal) {
          setAuthError(errMsg);
          break;
        }
      }
    }

    setIsSendingEmails(false);
    setPreviewEntry(null);
    setSendFeedback(
      failCount === 0
        ? {
            text: `Εστάλησαν επιτυχώς ${successCount} email μέσω Gmail για την ημερομηνία ${effectiveRoster.date}.`,
          }
        : {
            isError: true,
            text: `Ολοκληρώθηκε με ${successCount} επιτυχίες και ${failCount} σφάλματα${
              lastErrorMsg ? ` (${lastErrorMsg})` : ''
            }.`,
          }
    );
  };

  const inPdfCount = useMemo(() => rows.filter((r) => r.assignment).length, [rows]);
  const externalCount = useMemo(
    () => rows.filter((r) => isExternalAssignment(r.assignment)).length,
    [rows]
  );
  const internalCount = useMemo(
    () => rows.filter((r) => isInternalAssignment(r.assignment)).length,
    [rows]
  );
  const restCount = useMemo(
    () => rows.filter((r) => isDailyRestAssignment(r.assignment)).length,
    [rows]
  );
  const leavesOtherCount = useMemo(
    () => rows.filter((r) => isLeavesOtherAssignment(r.assignment)).length,
    [rows]
  );
  const notFoundCount = useMemo(() => rows.filter((r) => !r.assignment).length, [rows]);
  const readyCount = useMemo(
    () => rows.filter((r) => r.matchStatus === 'matched_with_email').length,
    [rows]
  );
  const withEmailTotal = useMemo(
    () =>
      colleagues.filter(
        (c) => isValidEmailAddress(c.email) || isValidEmailAddress(c.secondaryEmail)
      ).length,
    [colleagues]
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-4 px-6">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Υπηρεσία Αυτόματα
          </span>
          <span className="text-xs text-slate-500">
            {colleagues.length} συνάδελφοι · {withEmailTotal} με email
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-6 px-6 py-6">
        {authError && (
          <div className="flex items-center justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{authError}</span>
            </div>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="font-semibold underline"
            >
              Κλείσιμο
            </button>
          </div>
        )}

        {/* Top Row: Big Date Picker Box + PDF Upload */}
        <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
          {/* BIG DATE PICKER BOX */}
          <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 lg:col-span-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <Calendar className="h-5 w-5 text-blue-800" />
                <label
                  htmlFor="service-date-picker"
                  className="font-display text-base font-bold text-slate-900"
                >
                  Ημερομηνία Υπηρεσίας (ΗΗ/ΜΜ/ΕΕΕΕ)
                </label>
              </div>
              <p className="text-xs text-slate-500">
                Πληκτρολογήστε σε μορφή ΗΗ/ΜΜ/ΕΕΕΕ ή επιλέξτε από το ημερολόγιο.
              </p>

              <div className="relative mt-2 flex items-center">
                <input
                  id="service-date-picker"
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="ΗΗ/ΜΜ/ΕΕΕΕ"
                  value={selectedDateText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedDateText(val);
                    const iso = parseGreekDateToIso(val);
                    if (iso) {
                      setSelectedDateIso(iso);
                    }
                  }}
                  className="h-16 w-full rounded-lg border-2 border-blue-800/30 bg-slate-50 pl-4 pr-14 font-mono text-2xl font-bold tracking-wider text-slate-900 transition-colors focus:border-blue-800 focus:bg-white focus:outline-none"
                />
                <input
                  ref={datePickerRef}
                  type="date"
                  aria-label="Ημερολόγιο επιλογής ημερομηνίας"
                  value={selectedDateIso}
                  onChange={(e) => {
                    const iso = e.target.value;
                    if (iso) {
                      setSelectedDateIso(iso);
                      setSelectedDateText(formatIsoToGreekDate(iso));
                    }
                  }}
                  className="pointer-events-none absolute right-2 h-10 w-10 opacity-0"
                />
                <button
                  type="button"
                  onClick={() => {
                    const el = datePickerRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
                    if (el?.showPicker) {
                      el.showPicker();
                    } else {
                      el?.focus();
                      el?.click();
                    }
                  }}
                  title="Επιλογή από ημερολόγιο"
                  className="absolute right-2.5 flex h-11 w-11 items-center justify-center rounded-md border border-slate-200 bg-white text-blue-800 transition-colors hover:bg-blue-50"
                >
                  <Calendar className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-blue-800" />
                    <label
                      htmlFor="service-shift-hours"
                      className="text-xs font-semibold text-slate-800"
                    >
                      Ωράριο Υπηρεσίας
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {SHIFT_HOURS_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          shiftHoursManuallySetRef.current = true;
                          setSelectedShiftHours(preset);
                        }}
                        className={`rounded border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors ${
                          selectedShiftHours === preset
                            ? 'border-blue-800 bg-blue-800 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="service-shift-hours"
                  type="text"
                  value={selectedShiftHours}
                  onChange={(e) => {
                    shiftHoursManuallySetRef.current = true;
                    setSelectedShiftHours(e.target.value);
                  }}
                  placeholder="π.χ. 05:30-13:00"
                  className="h-9 w-full rounded-md border border-slate-300 bg-slate-50 px-3 font-mono text-sm font-semibold text-slate-900 focus:border-blue-800 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Επιλεγμένη ημερομηνία:{' '}
                <strong className="font-mono text-slate-900">
                  {formatIsoToGreekDate(selectedDateIso) || selectedDateText || '-'}
                </strong>
              </span>
              <span className="font-mono text-slate-600">
                Ωράριο:{' '}
                <strong className="text-slate-900">{selectedShiftHours || '—'}</strong>
                {parsedRoster?.shiftHours && selectedShiftHours !== parsedRoster.shiftHours && (
                  <button
                    type="button"
                    onClick={() => {
                      shiftHoursManuallySetRef.current = false;
                      setSelectedShiftHours(parsedRoster.shiftHours);
                    }}
                    className="ml-2 font-sans text-[11px] font-medium text-blue-800 underline hover:text-blue-950"
                  >
                    Επαναφορά ({parsedRoster.shiftHours})
                  </button>
                )}
              </span>
            </div>
          </div>

          {/* PDF UPLOAD BOX */}
          <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDropPdf}
              className="flex flex-1 flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center transition-colors hover:border-blue-400 hover:bg-blue-50/30"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={handlePdfFileChange}
                className="hidden"
              />
              {isParsingPdf ? (
                <div className="space-y-2.5 py-2">
                  <Loader2 className="mx-auto h-7 w-7 animate-spin text-blue-800" />
                  <p className="text-xs font-semibold text-slate-800">
                    Ανάλυση σκαναρισμένου PDF ({pdfFileName})...
                  </p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {parseProgress
                      ? parseProgress.totalJobs > 1
                        ? `${parseProgress.phase} (${parseProgress.doneJobs}/${parseProgress.totalJobs}) · ${parseProgress.elapsedSeconds}δ`
                        : `${parseProgress.phase} · ${parseProgress.elapsedSeconds}δ`
                      : 'Προετοιμασία...'}
                  </p>
                  <button
                    type="button"
                    onClick={cancelPdfParsing}
                    className="rounded border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Ακύρωση
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <FileText className="h-4 w-4 text-blue-800" />
                    <span>Σκαναρισμένο PDF Υπηρεσίας</span>
                    {parsedRoster && (
                      <span className="font-mono text-xs font-normal text-emerald-700">
                        · {pdfFileName} ({parsedRoster.assignments.length} άτομα)
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Ανεβάστε το σκαναρισμένο PDF για να συμπληρωθεί αυτόματα τι δουλεύει ο καθένας.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-blue-800 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-900 whitespace-nowrap shrink-0"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Επιλογή Αρχείου PDF
                    </button>
                  </div>
                </>
              )}
            </div>

            {pdfError && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{pdfError}</span>
                </div>
                {lastPdfRef.current && (
                  <button
                    type="button"
                    disabled={isParsingPdf}
                    onClick={() => {
                      if (lastPdfRef.current) {
                        void parsePdfBlob(lastPdfRef.current.blob, lastPdfRef.current.name);
                      }
                    }}
                    className="shrink-0 rounded border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-800 hover:bg-red-100"
                  >
                    Δοκιμή ξανά
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ONE SINGLE VERTICAL LIST OF COLLEAGUES */}
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">
                Συνάδελφοι ({rows.length})
              </h1>
              <p className="text-xs text-slate-500">
                Στο PDF: {inPdfCount} · Εξωτερική: {externalCount} · Εσωτερική: {internalCount} · Ανάπαυση: {restCount} · Άδειες & Λοιποί: {leavesOtherCount} · Δεν βρέθηκαν: {notFoundCount} · Έτοιμοι με email: {readyCount}
                {lastSyncedTime ? ` · Συγχρονισμός: ${lastSyncedTime}` : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={visibleSelectedReadyRows.length === 0 || isSendingEmails || !effectiveRoster}
                onClick={() => void executeSendEmails(visibleSelectedReadyRows)}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-blue-800 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isSendingEmails ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {listFilter === 'all'
                  ? `Αποστολή Email (${visibleSelectedReadyRows.length})`
                  : `Αποστολή: ${LIST_FILTER_LABELS[listFilter]} (${visibleSelectedReadyRows.length})`}
              </button>
            </div>
          </div>

          {showSheetSetup && (
            <div className="border-b border-slate-200 bg-blue-50/40 px-5 py-3.5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="url"
                  value={sheetUrlInput}
                  onChange={(e) => setSheetUrlInput(e.target.value)}
                  placeholder="Επικολλήστε 1 φορά το URL του Google Sheet (ΥΠΗΡΕΣΙΑ ΑΥΤΟΜΑΤΗ)..."
                  className="h-9 flex-1 rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isSyncingSheet || !sheetUrlInput.trim()}
                    onClick={() =>
                      syncFromGoogleSheet(sheetUrlInput, {
                        silent: false,
                        persistOnSuccess: true,
                      })
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-800 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isSyncingSheet && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Αποθήκευση & Σύνδεση
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSheetSetup(false);
                      setSheetError(null);
                    }}
                    className="inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Κλείσιμο
                  </button>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-600">
                Αποθηκεύεται 1 φορά: ό,τι προσθέτετε, σβήνετε ή αλλάζετε στο Google Sheet (και
                τα email) θα ενημερώνεται αυτόματα χωρίς νέο Publish. Στο «Κοινή Χρήση» του
                φύλλου πρέπει να είναι «Όποιος έχει τον σύνδεσμο → Αναγνώστης».
              </p>
            </div>
          )}

          {sheetError && (
            <div className="flex items-center justify-between gap-4 border-b border-red-200 bg-red-50 px-5 py-3 text-xs text-red-800">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{sheetError}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowSheetSetup(true)}
                  className="font-semibold underline"
                >
                  Αλλαγή συνδέσμου
                </button>
                <button
                  type="button"
                  onClick={() => setSheetError(null)}
                  className="font-semibold underline"
                >
                  Κλείσιμο
                </button>
              </div>
            </div>
          )}

          {sendFeedback && (
            <div
              className={`flex items-center justify-between border-b px-5 py-3 text-xs ${
                sendFeedback.isError
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {sendFeedback.isError ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-700" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <span>{sendFeedback.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setSendFeedback(null)}
                className="font-semibold underline"
              >
                Κλείσιμο
              </button>
            </div>
          )}

          {/* Search & Simple Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Αναζήτηση επωνύμου, email ή υπηρεσίας..."
                  className="h-9 w-64 rounded-md border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setListFilter('all')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    listFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Όλοι ({rows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setListFilter('external')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    listFilter === 'external' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Εξωτερική Υπηρεσία ({externalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setListFilter('internal')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    listFilter === 'internal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Εσωτερική Υπηρεσία ({internalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setListFilter('rest')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    listFilter === 'rest' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Ημερήσια Ανάπαυση ({restCount})
                </button>
                <button
                  type="button"
                  onClick={() => setListFilter('leaves_other')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    listFilter === 'leaves_other'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Άδειες & Λοιποί ({leavesOtherCount})
                </button>
                <button
                  type="button"
                  onClick={() => setListFilter('not_found')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    listFilter === 'not_found' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Δεν βρέθηκαν ({notFoundCount})
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1 text-xs">
                <span className="px-1.5 text-[11px] font-medium text-slate-500">Email:</span>
                {(
                  [
                    { id: 'both', label: '1ο & 2ο' },
                    { id: 'primary', label: 'Μόνο 1ο' },
                    { id: 'secondary', label: 'Μόνο 2ο' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => applyEmailTargetMode(opt.id)}
                    className={`rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      emailTargetMode === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {visibleSelectableReadyRows.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={selectAllReady}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Επιλογή όλων στην καρτέλα ({visibleSelectableReadyRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    Καθαρισμός
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="w-10 px-4 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={
                        visibleSelectableReadyRows.length > 0 &&
                        visibleSelectableReadyRows.every((r) => r.selected)
                      }
                      disabled={visibleSelectableReadyRows.length === 0}
                      onChange={(e) => {
                        if (e.target.checked) selectAllReady();
                        else clearSelection();
                      }}
                      aria-label="Επιλογή όλων στην καρτέλα"
                      className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800 disabled:opacity-35"
                    />
                  </th>
                  <th className="px-3 py-2.5 font-mono">Α/Α</th>
                  <th className="px-3 py-2.5">Βαθμός</th>
                  <th className="px-3 py-2.5">Επώνυμο & Όνομα</th>
                  <th className="px-3 py-2.5">Email (1ο / 2ο)</th>
                  <th className="px-3 py-2.5">Κείμενο Αποστολής</th>
                  <th className="px-3 py-2.5">Κατάσταση</th>
                  <th className="px-4 py-2.5 text-right">Αποστολή Email</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((row, idx) => {
                  const rawPrimary = (row.colleague?.email || '').trim();
                  const rawSecondary = (row.colleague?.secondaryEmail || '').trim();
                  const { primary: primaryEmail, secondary: secondaryEmail } =
                    getRowAvailableEmails(row.colleague);
                  const targetEmails = getRowTargetEmails(row);
                  const hasValidEmail = targetEmails.length > 0;
                  const canSelect = Boolean(row.assignment && hasValidEmail);
                  const entry = toMatchedEntry(row);
                  const renderedEmail =
                    entry && effectiveRoster
                      ? renderEmailForEntry(emailTemplate, effectiveRoster, entry)
                      : null;

                  return (
                    <tr
                      key={row.rowKey}
                      className={`transition-colors hover:bg-slate-50/80 ${
                        row.selected ? 'bg-blue-50/30' : ''
                      }`}
                    >
                      <td className="px-4 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          disabled={!canSelect || row.sendStatus === 'sent'}
                          onChange={() => toggleRowSelection(row.rowKey)}
                          aria-label={`Επιλογή ${row.colleague?.lastName || row.assignment?.lastName}`}
                          className="h-4 w-4 rounded border-slate-300 text-blue-800 focus:ring-blue-800 disabled:opacity-35"
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                        {row.colleague?.rank || row.assignment?.rank || '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {row.colleague
                            ? `${row.colleague.lastName} ${row.colleague.firstName}`
                            : `${row.assignment?.lastName} ${row.assignment?.firstNameAbbrev}`}
                        </div>
                        {row.colleague?.customText && (
                          <div className="text-[11px] text-slate-500">
                            {row.colleague.customText}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        {primaryEmail && secondaryEmail ? (
                          <div className="space-y-1">
                            <label className="flex cursor-pointer items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={row.usePrimaryEmail}
                                onChange={() => toggleRowEmailSlot(row.rowKey, 'primary')}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                              />
                              <span
                                className={
                                  row.usePrimaryEmail
                                    ? 'text-slate-900'
                                    : 'text-slate-400 line-through'
                                }
                              >
                                {primaryEmail}
                              </span>
                              <span className="font-sans text-[10px] text-slate-400">1ο</span>
                            </label>
                            <label className="flex cursor-pointer items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={row.useSecondaryEmail}
                                onChange={() => toggleRowEmailSlot(row.rowKey, 'secondary')}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                              />
                              <span
                                className={
                                  row.useSecondaryEmail
                                    ? 'text-slate-900'
                                    : 'text-slate-400 line-through'
                                }
                              >
                                {secondaryEmail}
                              </span>
                              <span className="font-sans text-[10px] text-slate-400">2ο</span>
                            </label>
                          </div>
                        ) : rawPrimary || rawSecondary ? (
                          <div className="space-y-0.5">
                            {rawPrimary && (
                              <div className="flex items-center gap-1.5">
                                {primaryEmail ? (
                                  <span
                                    className={
                                      row.usePrimaryEmail
                                        ? 'text-slate-900'
                                        : 'text-slate-400 line-through'
                                    }
                                  >
                                    {primaryEmail}
                                  </span>
                                ) : (
                                  <span className="text-amber-700">
                                    {rawPrimary}{' '}
                                    <span className="font-sans text-[10px]">(1ο · χωρίς @)</span>
                                  </span>
                                )}
                              </div>
                            )}
                            {rawSecondary && (
                              <div className="flex items-center gap-1.5">
                                {secondaryEmail ? (
                                  <>
                                    <span
                                      className={
                                        row.useSecondaryEmail
                                          ? 'text-slate-900'
                                          : 'text-slate-400 line-through'
                                      }
                                    >
                                      {secondaryEmail}
                                    </span>
                                    <span className="font-sans text-[10px] text-slate-400">
                                      (2ο)
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-amber-700">
                                    {rawSecondary}{' '}
                                    <span className="font-sans text-[10px]">(2ο · χωρίς @)</span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="font-sans text-slate-400">—</span>
                        )}
                      </td>
                      <td className="max-w-md px-3 py-2.5">
                        {editingRowKey === row.rowKey && editDraft ? (
                          <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50/40 p-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-700">
                                Ωράριο:
                              </span>
                              <input
                                type="text"
                                value={editDraft.shiftHours}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, shiftHours: e.target.value })
                                }
                                placeholder="π.χ. 05:30-13:00"
                                className="h-7 w-28 rounded border border-slate-300 bg-white px-2 font-mono text-[11px] font-semibold text-slate-900 focus:border-blue-800 focus:outline-none"
                              />
                              {SHIFT_HOURS_PRESETS.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    setEditDraft({ ...editDraft, shiftHours: preset })
                                  }
                                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                                    editDraft.shiftHours === preset
                                      ? 'border-blue-800 bg-blue-800 text-white'
                                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={editDraft.dutyCategory}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, dutyCategory: e.target.value })
                                }
                                placeholder="Κατηγορία (π.χ. ΤΟΜΕΑΣ, ΟΔΗΓΟΣ ΕΠΟΠΤΗ)"
                                className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] text-slate-900 focus:border-blue-800 focus:outline-none"
                              />
                              <input
                                type="text"
                                value={editDraft.dutyLocation}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, dutyLocation: e.target.value })
                                }
                                placeholder="Θέση / Τομέας (π.χ. ΜΕΓΑΡΩΝ)"
                                className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] text-slate-900 focus:border-blue-800 focus:outline-none"
                              />
                            </div>
                            <div className="flex flex-wrap items-center gap-1">
                              {(['Α ΚΕΝΤΡΟ', 'Β ΚΕΝΤΡΟ', 'Ε ΚΕΝΤΡΟ'] as const).map((cOpt) => (
                                <button
                                  key={cOpt}
                                  type="button"
                                  onClick={() => setEditDraft({ ...editDraft, center: cOpt })}
                                  className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                    editDraft.center === cOpt
                                      ? 'border-blue-800 bg-blue-800 text-white'
                                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  {cOpt}
                                </button>
                              ))}
                              <input
                                type="text"
                                value={editDraft.center}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, center: e.target.value })
                                }
                                placeholder="Κέντρο"
                                className="h-6 min-w-[100px] flex-1 rounded border border-slate-300 bg-white px-2 text-[11px] text-slate-900 focus:border-blue-800 focus:outline-none"
                              />
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              <input
                                type="text"
                                value={editDraft.callsign}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, callsign: e.target.value })
                                }
                                placeholder="Σταθμός (Α 8-1)"
                                className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] text-slate-900 focus:border-blue-800 focus:outline-none"
                              />
                              <input
                                type="text"
                                value={editDraft.vehicle}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, vehicle: e.target.value })
                                }
                                placeholder="Όχημα (Ε.Α.36131)"
                                className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] text-slate-900 focus:border-blue-800 focus:outline-none"
                              />
                              <input
                                type="text"
                                value={editDraft.role}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, role: e.target.value })
                                }
                                placeholder="Ρόλος"
                                className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] text-slate-900 focus:border-blue-800 focus:outline-none"
                              />
                            </div>
                            <input
                              type="text"
                              value={editDraft.partner}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, partner: e.target.value })
                              }
                              placeholder="Πλήρωμα (π.χ. ΟΔ / ΣΥ / ΤΡ)"
                              className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-[11px] text-slate-900 focus:border-blue-800 focus:outline-none"
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={cancelEditingRow}
                                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Ακύρωση
                              </button>
                              <button
                                type="button"
                                onClick={() => saveEditingRow(row)}
                                className="rounded bg-blue-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-900"
                              >
                                Αποθήκευση
                              </button>
                            </div>
                          </div>
                        ) : row.assignment ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-900">
                              {row.assignment.dutyCategory}
                              {row.assignment.dutyLocation
                                ? ` · ${row.assignment.dutyLocation}`
                                : ''}
                              {row.assignment.center ? ` (${row.assignment.center})` : ''}
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {[
                                row.assignment.callsign && `Σταθμός: ${row.assignment.callsign}`,
                                row.assignment.vehicle && `Όχημα: ${row.assignment.vehicle}`,
                                row.assignment.role,
                                ...resolveAssignmentPartners(row.assignment).map(
                                  (p) => `${p.label}: ${p.name}`
                                ),
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                            {(row.assignment.customSubject || row.assignment.customBody) &&
                              renderedEmail && (
                                <div className="mt-1 rounded border border-blue-200 bg-blue-50/50 px-2.5 py-1.5 text-[11px] text-slate-800">
                                  <div className="font-semibold text-blue-950">
                                    Θέμα: {renderedEmail.subject}
                                  </div>
                                  <div className="mt-0.5 max-h-36 overflow-y-auto whitespace-pre-line break-words leading-snug text-slate-700">
                                    {renderedEmail.body}
                                  </div>
                                </div>
                              )}
                            {editingHoursRowKey === row.rowKey ? (
                              <div className="mt-1 flex flex-wrap items-center gap-1 rounded border border-blue-200 bg-blue-50/50 p-1.5">
                                <input
                                  type="text"
                                  value={hoursDraft}
                                  onChange={(e) => setHoursDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') saveRowShiftHours(row.rowKey, hoursDraft);
                                    if (e.key === 'Escape') setEditingHoursRowKey(null);
                                  }}
                                  placeholder="05:30-13:00"
                                  className="h-6 w-24 rounded border border-slate-300 bg-white px-1.5 font-mono text-[11px] font-semibold text-slate-900 focus:border-blue-800 focus:outline-none"
                                />
                                {SHIFT_HOURS_PRESETS.map((preset) => (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => saveRowShiftHours(row.rowKey, preset)}
                                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                                      hoursDraft === preset
                                        ? 'border-blue-800 bg-blue-800 text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {preset}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => saveRowShiftHours(row.rowKey, hoursDraft)}
                                  className="rounded bg-blue-800 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-blue-900"
                                >
                                  Αποθήκευση
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingHoursRowKey(null)}
                                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                                >
                                  Ακύρωση
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRowKey(null);
                                    setEditingHoursRowKey(row.rowKey);
                                    setHoursDraft(
                                      row.assignment?.shiftHours !== undefined
                                        ? row.assignment.shiftHours
                                        : effectiveRoster.shiftHours
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-700 hover:text-blue-800 hover:underline"
                                  title="Κλικ για αλλαγή ωραρίου αυτού του συναδέλφου"
                                >
                                  <Clock className="h-3 w-3 text-blue-800" />
                                  <span>
                                    Ωράριο:{' '}
                                    {(row.assignment.shiftHours !== undefined
                                      ? row.assignment.shiftHours
                                      : effectiveRoster.shiftHours) || '—'}
                                  </span>
                                  {row.assignment.shiftHours !== undefined &&
                                    row.assignment.shiftHours !== effectiveRoster.shiftHours && (
                                      <span className="font-sans text-[10px] text-blue-800">
                                        (τροποπ.)
                                      </span>
                                    )}
                                </button>
                                {renderedEmail && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (entry) setPreviewEntry(entry);
                                    }}
                                    className="text-[11px] font-medium text-blue-800 underline hover:text-blue-950"
                                  >
                                    {row.assignment.customBody || row.assignment.customSubject
                                      ? 'Προβολή / Επεξεργασία (τροποποιημένο)'
                                      : 'Προβολή / Επεξεργασία email'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => startEditingRow(row)}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                                >
                                  <Pencil className="h-3 w-3" />
                                  Αλλαγή στοιχείων
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEditingRow(row)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-blue-800"
                          >
                            <Plus className="h-3 w-3" />
                            Προσθήκη κειμένου αποστολής
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.sendStatus === 'sent' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Εστάλη
                          </span>
                        ) : row.sendStatus === 'sending' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-blue-800 whitespace-nowrap">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Αποστολή...
                          </span>
                        ) : row.sendStatus === 'error' ? (
                          <span
                            className="inline-flex items-center gap-1 font-medium text-red-700 whitespace-nowrap"
                            title={row.sendError}
                          >
                            <AlertCircle className="h-3.5 w-3.5" />
                            Σφάλμα
                          </span>
                        ) : row.matchStatus === 'matched_with_email' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Έτοιμο
                          </span>
                        ) : row.matchStatus === 'matched_no_email' ? (
                          <span className="font-medium text-amber-700 whitespace-nowrap">
                            Χωρίς Email
                          </span>
                        ) : row.matchStatus === 'pdf_only' ? (
                          <span className="text-slate-500 whitespace-nowrap">Μόνο στο PDF</span>
                        ) : parsedRoster ? (
                          <span
                            className="text-slate-400 whitespace-nowrap"
                            title="Δεν βρέθηκε στο ανεβασμένο PDF"
                          >
                            Δεν βρέθηκε
                          </span>
                        ) : (
                          <span className="text-slate-400 whitespace-nowrap">Αναμονή PDF</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {row.assignment ? (
                          <button
                            type="button"
                            disabled={!hasValidEmail || isSendingEmails || row.sendStatus === 'sending'}
                            onClick={() => void executeSendEmails([row])}
                            className="inline-flex items-center gap-1.5 rounded-md bg-blue-800 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0"
                          >
                            <Send className="h-3 w-3" />
                            {row.sendStatus === 'sent' ? 'Αποστολή ξανά' : 'Αποστολή Email'}
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <EmailPreviewModal
        entry={previewEntry}
        roster={effectiveRoster}
        template={emailTemplate}
        canSend={!isSendingEmails}
        usePrimaryEmail={
          previewEntry
            ? rows.find((r) => r.assignment?.id === previewEntry.assignment.id)
                ?.usePrimaryEmail ?? true
            : true
        }
        useSecondaryEmail={
          previewEntry
            ? rows.find((r) => r.assignment?.id === previewEntry.assignment.id)
                ?.useSecondaryEmail ?? true
            : true
        }
        onToggleEmailSlot={(slot) => {
          if (!previewEntry) return;
          const matchingRow = rows.find(
            (r) => r.assignment?.id === previewEntry.assignment.id
          );
          if (matchingRow) {
            toggleRowEmailSlot(matchingRow.rowKey, slot);
          }
        }}
        onClose={() => setPreviewEntry(null)}
        onSaveCustomText={saveCustomEmailForAssignment}
        onSendSingle={(updatedEntry) => {
          const matchingRow = rows.find(
            (r) => r.assignment?.id === updatedEntry.assignment.id
          );
          if (matchingRow) {
            void executeSendEmails([
              {
                ...matchingRow,
                assignment: updatedEntry.assignment,
              },
            ]);
          }
        }}
      />
    </div>
  );
}
