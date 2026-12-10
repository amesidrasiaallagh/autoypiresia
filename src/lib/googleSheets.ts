import { SheetColleague } from '../types';

export const DEFAULT_SPREADSHEET_ID = '1DFnSLos0rCEHqeQZ8q9x__th1pv1MBfAAZr7_9rDGPI';

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheetNames: string[];
}

export async function fetchSpreadsheetMetadata(
  accessToken: string,
  spreadsheetIdOrUrl: string
): Promise<SpreadsheetMetadata> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetIdOrUrl);
  if (!spreadsheetId) {
    throw new Error('Παρακαλώ εισάγετε έγκυρο σύνδεσμο ή αναγνωριστικό (ID) Google Sheets.');
  }

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=properties.title,sheets.properties.title`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg = errBody?.error?.message || `Σφάλμα Google Sheets (${res.status})`;
    if (res.status === 401) {
      throw new Error('Η συνεδρία Google έληξε. Συνδεθείτε ξανά με τον λογαριασμό σας.');
    }
    if (res.status === 403 || res.status === 404) {
      throw new Error(
        `Δεν βρέθηκε το φύλλο (${res.status}). Κάντε Αντιγραφή (Ctrl+C) τον σύνδεσμο από τη γραμμή διευθύνσεων της καρτέλας «ΥΠΗΡΕΣΙΑ ΑΥΤΟΜΑΤΗ» και επικολλήστε τον εδώ (με το ίδιο Google email).`
      );
    }
    throw new Error(msg);
  }

  const data = await res.json();
  const sheetNames: string[] = Array.isArray(data.sheets)
    ? data.sheets.map((s: { properties?: { title?: string } }) => s.properties?.title || '').filter(Boolean)
    : [];

  return {
    spreadsheetId,
    title: data.properties?.title || 'Χωρίς τίτλο',
    sheetNames,
  };
}

export async function fetchColleaguesFromSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<SheetColleague[]> {
  const range = `'${sheetName.replace(/'/g, "''")}'!A1:E1000`;
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Αποτυχία ανάγνωσης φύλλου (${res.status})`);
  }

  const data = await res.json();
  const rows: string[][] = Array.isArray(data.values) ? data.values : [];
  if (rows.length === 0) return [];

  // Detect header row (row 0 usually: Βαθμός | Επώνυμο | Όνομα | EMAIL | ΚΕΙΜΕΝΟ)
  const firstRow = rows[0].map((cell) => (cell || '').trim().toUpperCase());
  const hasHeader =
    firstRow.some((c) => c.includes('ΕΠΩΝΥΜ') || c.includes('ΟΝΟΜ') || c.includes('EMAIL') || c.includes('ΒΑΘΜ'));

  const startIndex = hasHeader ? 1 : 0;
  const colleagues: SheetColleague[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const rank = (row[0] || '').trim();
    const lastName = (row[1] || '').trim();
    const firstName = (row[2] || '').trim();
    const email = (row[3] || '').trim();
    const customText = (row[4] || '').trim();

    if (!lastName && !firstName && !email) continue;

    colleagues.push({
      rowIndex: i + 1, // 1-based row number in Google Sheets
      rank,
      lastName,
      firstName,
      email,
      customText,
    });
  }

  return colleagues;
}

export async function updateSheetColleagueRow(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  colleague: SheetColleague
): Promise<void> {
  const safeSheet = `'${sheetName.replace(/'/g, "''")}'`;
  const range = `${safeSheet}!D${colleague.rowIndex}:E${colleague.rowIndex}`;

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range,
        majorDimension: 'ROWS',
        values: [[colleague.email, colleague.customText]],
      }),
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `Αποτυχία ενημέρωσης γραμμής (${res.status})`);
  }
}
