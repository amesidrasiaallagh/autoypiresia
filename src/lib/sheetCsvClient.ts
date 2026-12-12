import { SheetColleague } from '../types';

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

export async function fetchGoogleSheetColleaguesDirect(sheetUrl: string): Promise<SheetColleague[]> {
  const parsed = parseGoogleSheetUrl(sheetUrl);
  if (!parsed) {
    throw new Error(
      'Μη έγκυρος σύνδεσμος Google Sheets. Επικολλήστε ολόκληρο το URL από τη γραμμή διευθύνσεων του φύλλου σας.'
    );
  }

  // gviz endpoint returns CORS-enabled CSV when sheet is shared as "Anyone with the link"
  const gvizUrl = `https://docs.google.com/spreadsheets/d/${parsed.spreadsheetId}/gviz/tq?tqx=out:csv&headers=1&gid=${parsed.gid}&_=${Date.now()}`;
  const response = await fetch(gvizUrl, {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store',
    headers: { Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.8' },
  });

  if (response.status === 404) {
    throw new Error('Δεν βρέθηκε το Υπολογιστικό Φύλλο (404).');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      'Δεν υπάρχει πρόσβαση ανάγνωσης στο Google Sheet. Στο "Κοινή Χρήση" ορίστε: "Όποιος έχει τον σύνδεσμο -> Αναγνώστης".'
    );
  }
  if (!response.ok) {
    throw new Error(`Σφάλμα φόρτωσης Google Sheet (${response.status}).`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const bodyText = await response.text();
  if (contentType.includes('text/html') || bodyText.trimStart().startsWith('<')) {
    throw new Error(
      'Το Google Sheet ζητά σύνδεση. Στο Google Sheets πατήστε "Κοινή Χρήση" και επιλέξτε "Όποιος έχει τον σύνδεσμο -> Αναγνώστης".'
    );
  }

  const matrix = parseCsvMatrix(bodyText);
  if (matrix.length === 0) return [];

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
  const colleagues: SheetColleague[] = [];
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

  return colleagues;
}
