import { MatchedRosterEntry, ParsedRoster, RosterAssignment } from '../types';

export interface EmailTemplateConfig {
  subjectTemplate: string;
  bodyTemplate: string;
}

export const DEFAULT_EMAIL_TEMPLATE: EmailTemplateConfig = {
  subjectTemplate: 'Υπηρεσία {ΗΜΕΡΟΜΗΝΙΑ}',
  bodyTemplate: `Καλησπέρα {ΒΑΘΜΟΣ} {ΕΠΩΝΥΜΟ} {ΟΝΟΜΑ},

Σας ενημερώνουμε για την υπηρεσία σας:

• Ημερομηνία: {ΗΜΕΡΟΜΗΝΙΑ} ({ΩΡΑΡΙΟ})
• Υπηρεσία: {ΥΠΗΡΕΣΙΑ}
• Κατηγορία / Θέση: {ΚΑΤΗΓΟΡΙΑ} — {ΘΕΣΗ_ΤΟΜΕΑΣ}
• Ρόλος: {ΡΟΛΟΣ}
• Σταθμός / Όχημα: {ΚΑΛΛΙΦΩΝΟ} {ΟΧΗΜΑ}
{ΠΛΗΡΩΜΑ}
• Κέντρο: {ΚΕΝΤΡΟ}
{ΚΕΙΜΕΝΟ_ΦΥΛΛΟΥ}
Με εκτίμηση,
Γραμματεία Α' Αλλαγής Περιπολικών`,
};

export const TEMPLATE_PLACEHOLDERS = [
  { token: '{ΒΑΘΜΟΣ}', label: 'Βαθμός' },
  { token: '{ΕΠΩΝΥΜΟ}', label: 'Επώνυμο' },
  { token: '{ΟΝΟΜΑ}', label: 'Όνομα' },
  { token: '{ΗΜΕΡΟΜΗΝΙΑ}', label: 'Ημερομηνία' },
  { token: '{ΩΡΑΡΙΟ}', label: 'Ωράριο' },
  { token: '{ΥΠΗΡΕΣΙΑ}', label: 'Τίτλος Υπηρεσίας' },
  { token: '{ΚΑΤΗΓΟΡΙΑ}', label: 'Κατηγορία' },
  { token: '{ΘΕΣΗ_ΤΟΜΕΑΣ}', label: 'Θέση / Τομέας' },
  { token: '{ΚΑΛΛΙΦΩΝΟ}', label: 'Σταθμός (π.χ. Α 1-1)' },
  { token: '{ΟΧΗΜΑ}', label: 'Όχημα (π.χ. Ε.Α.36918)' },
  { token: '{ΡΟΛΟΣ}', label: 'Ρόλος' },
  { token: '{ΠΛΗΡΩΜΑ}', label: 'Πλήρωμα (Οδηγός / Συνοδηγός / ΤΡ)' },
  { token: '{ΚΕΝΤΡΟ}', label: 'Κέντρο / Διεύθυνση' },
  { token: '{ΚΕΙΜΕΝΟ_ΦΥΛΛΟΥ}', label: 'Στήλη ΚΕΙΜΕΝΟ φύλλου' },
];

export function getPartnerRoleLabel(roleCode: string): string {
  const r = (roleCode || '').trim().toUpperCase();
  if (r === 'ΟΔ' || r.includes('ΟΔΗΓ')) return 'Οδηγός';
  if (r === 'ΣΥ' || r.includes('ΣΥΝΟΔΗΓ')) return 'Συνοδηγός';
  if (r === 'ΤΡ' || r.includes('ΤΡΙΤ')) return 'Τρίτος (ΤΡ)';
  return 'Πλήρωμα';
}

export function resolveAssignmentPartners(
  assignment: Pick<RosterAssignment, 'role' | 'partner' | 'partners'>
): Array<{ label: string; name: string }> {
  if (assignment.partners && assignment.partners.length > 0) {
    const structured = assignment.partners
      .map((p) => ({
        label: getPartnerRoleLabel(p.role),
        name: (p.name || '').trim(),
      }))
      .filter((p) => Boolean(p.name));
    if (structured.length > 0) return structured;
  }

  const rawPartner = (assignment.partner || '').trim();
  if (!rawPartner || rawPartner === '-') return [];

  const parts = rawPartner
    .split(/\s*\/\s*|\s*\n\s*/)
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== '-');

  const myRole = (assignment.role || '').trim().toUpperCase();
  const isDriver = myRole.includes('(ΟΔ)') || myRole === 'ΟΔ';
  const isCoDriver = myRole.includes('(ΣΥ)') || myRole === 'ΣΥ';
  const isThird = myRole.includes('(ΤΡ)') || myRole === 'ΤΡ';

  return parts.map((part, idx) => {
    const explicit = /^(Οδηγός|ΟΔ|Συνοδηγός|ΣΥ|Τρίτος(?:\s*\(ΤΡ\))?|ΤΡ|Πλήρωμα)\s*[:–-]\s*(.+)$/i.exec(
      part
    );
    if (explicit) {
      return {
        label: getPartnerRoleLabel(explicit[1]),
        name: explicit[2].trim(),
      };
    }

    let label = 'Πλήρωμα';
    if (isDriver) {
      label = idx === 0 ? 'Συνοδηγός' : 'Τρίτος (ΤΡ)';
    } else if (isCoDriver) {
      label = idx === 0 ? 'Οδηγός' : 'Τρίτος (ΤΡ)';
    } else if (isThird) {
      label = idx === 0 ? 'Οδηγός' : idx === 1 ? 'Συνοδηγός' : 'Πλήρωμα';
    }
    return { label, name: part };
  });
}

export function renderEmailForEntry(
  template: EmailTemplateConfig,
  roster: ParsedRoster,
  entry: MatchedRosterEntry
): { subject: string; body: string } {
  const { assignment, colleague } = entry;
  const shiftHours = (
    assignment.shiftHours !== undefined ? assignment.shiftHours : roster.shiftHours || ''
  ).trim();
  const resolvedPartners = resolveAssignmentPartners(assignment);
  const partnerLines = resolvedPartners.map((p) => `• ${p.label}: ${p.name}`).join('\n');
  const partnerSummary =
    resolvedPartners.map((p) => `${p.label}: ${p.name}`).join(' / ') || '-';

  const replacements: Record<string, string> = {
    '{ΒΑΘΜΟΣ}': colleague?.rank || assignment.rank || '',
    '{ΕΠΩΝΥΜΟ}': colleague?.lastName || assignment.lastName || '',
    '{ΟΝΟΜΑ}': colleague?.firstName || assignment.firstNameAbbrev || '',
    '{ΗΜΕΡΟΜΗΝΙΑ}': roster.date || '-',
    '{ΩΡΑΡΙΟ}': shiftHours,
    '{ΥΠΗΡΕΣΙΑ}': roster.serviceTitle || 'ΥΠΗΡΕΣΙΑ - ΑΛΛΑΓΗ ΠΕΡΙΠΟΛΙΚΩΝ',
    '{ΚΑΤΗΓΟΡΙΑ}': assignment.dutyCategory || '-',
    '{ΘΕΣΗ_ΤΟΜΕΑΣ}': assignment.dutyLocation || '-',
    '{ΚΑΛΛΙΦΩΝΟ}': assignment.callsign || '-',
    '{ΟΧΗΜΑ}': assignment.vehicle || '',
    '{ΡΟΛΟΣ}': assignment.role || '-',
    '{ΠΛΗΡΩΜΑ}': partnerLines,
    '{ΣΥΝΟΔΟΣ}': partnerSummary,
    '{ΣΥΝΕΡΓΑΤΗΣ}': partnerSummary,
    '{ΚΕΝΤΡΟ}': assignment.center || '-',
    '{ΚΕΙΜΕΝΟ_ΦΥΛΛΟΥ}': colleague?.customText ? `\nΣημείωση: ${colleague.customText}\n` : '',
  };

  let subject =
    typeof assignment.customSubject === 'string' && assignment.customSubject.trim()
      ? assignment.customSubject
      : template.subjectTemplate;
  let body =
    typeof assignment.customBody === 'string' && assignment.customBody.trim()
      ? assignment.customBody
      : template.bodyTemplate;

  // Migrate legacy static partner line into dynamic role-labeled lines
  body = body.replace(
    /^[ \t]*•[ \t]*(?:Συνοδός|Συνεργάτης):[ \t]*\{(?:ΣΥΝΟΔΟΣ|ΣΥΝΕΡΓΑΤΗΣ)\}[ \t]*$/gm,
    '{ΠΛΗΡΩΜΑ}'
  );

  if (!shiftHours) {
    subject = subject.replace(/\s*\(\{ΩΡΑΡΙΟ\}\)/g, '');
    body = body.replace(/\s*\(\{ΩΡΑΡΙΟ\}\)/g, '');
  }

  const locClean = (assignment.dutyLocation || '').trim();
  const catClean = (assignment.dutyCategory || '').trim();
  if (!locClean || locClean === catClean) {
    subject = subject.replace(/\s*[—–-]\s*\{ΘΕΣΗ_ΤΟΜΕΑΣ\}/g, '').replace(/\{ΘΕΣΗ_ΤΟΜΕΑΣ\}/g, '');
    body = body.replace(/\s*[—–-]\s*\{ΘΕΣΗ_ΤΟΜΕΑΣ\}/g, '').replace(/\{ΘΕΣΗ_ΤΟΜΕΑΣ\}/g, '');
  }

  if (!partnerLines) {
    subject = subject.replace(/[ \t]*\{ΠΛΗΡΩΜΑ\}/g, '');
    body = body.replace(/^[ \t]*\{ΠΛΗΡΩΜΑ\}[ \t]*\r?\n?/gm, '');
  }

  for (const [token, value] of Object.entries(replacements)) {
    subject = subject.split(token).join(value);
    body = body.split(token).join(value);
  }

  // Clean extra spaces/blank lines
  subject = subject.replace(/\s+/g, ' ').trim();
  body = body.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  return { subject, body };
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function utf8ToBase64Url(str: string): string {
  return utf8ToBase64(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeRfc2047Subject(subject: string): string {
  return `=?UTF-8?B?${utf8ToBase64(subject)}?=`;
}

export async function sendGmailMessage(
  accessToken: string,
  toEmail: string,
  subject: string,
  body: string
): Promise<{ id: string }> {
  const rawMessage = [
    `To: ${toEmail}`,
    `Subject: ${encodeRfc2047Subject(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    utf8ToBase64(body),
  ].join('\r\n');

  const encodedRaw = utf8ToBase64Url(rawMessage);

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encodedRaw }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const msg = errBody?.error?.message || `Αποτυχία αποστολής email (${res.status})`;
    if (res.status === 401) {
      throw new Error('Η συνεδρία Google έληξε. Συνδεθείτε ξανά.');
    }
    throw new Error(msg);
  }

  return res.json();
}
