import {
  MatchedRosterEntry,
  ParsedRoster,
  RosterAssignment,
  SheetColleague,
} from '../types';

export function normalizeGreek(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^Α-ΩA-Z0-9]/g, '');
}

function rankCompatibilityScore(sheetRank: string, pdfRank: string): number {
  const s = normalizeGreek(sheetRank);
  const p = normalizeGreek(pdfRank);
  if (!s || !p) return 0;
  if (s === p) return 3;
  // Common Greek police rank abbreviations
  const prefixes = ['ΥΒ', 'ΑΝΘ', 'ΑΡΧ', 'ΥΠΑΡΧ', 'ΑΣΤ', 'ΕΙΔΦΡ'];
  for (const pref of prefixes) {
    if (s.startsWith(pref) && p.startsWith(pref)) return 2;
  }
  if (s.slice(0, 3) === p.slice(0, 3)) return 1;
  return 0;
}

function levDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp = Array.from({ length: m + 1 }, (_, i) => i);
  for (let j = 1; j <= n; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= m; i++) {
      const tmp = dp[i];
      dp[i] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }
  }
  return dp[m];
}

function isFirstPrefixCompatible(sheetFirst: string, pdfFirst: string): boolean {
  const cFirst = normalizeGreek(sheetFirst);
  if (!pdfFirst || !cFirst) return false;
  if (cFirst.startsWith(pdfFirst) || pdfFirst.startsWith(cFirst)) return true;
  if (pdfFirst.length >= 3 && cFirst.length >= 3) {
    const len = Math.min(pdfFirst.length, cFirst.length, 4);
    return levDistance(cFirst.slice(0, len), pdfFirst.slice(0, len)) <= 1;
  }
  return false;
}

export function findBestColleagueMatch(
  assignment: RosterAssignment,
  colleagues: SheetColleague[]
): { colleague: SheetColleague | null; confidence: 'exact' | 'partial' | 'none' } {
  const pdfLast = normalizeGreek(assignment.lastName);
  const pdfFirst = normalizeGreek(assignment.firstNameAbbrev);

  if (!pdfLast) {
    return { colleague: null, confidence: 'none' };
  }

  const sameLastName = colleagues.filter(
    (c) => normalizeGreek(c.lastName) === pdfLast
  );

  // Exact prefix match on first name (e.g. ΧΡΗΣΤΟΣ startsWith ΧΡΗΣ)
  const firstMatches = sameLastName.filter((c) => {
    const cFirst = normalizeGreek(c.firstName);
    if (!pdfFirst || !cFirst) return false;
    return cFirst.startsWith(pdfFirst) || pdfFirst.startsWith(cFirst);
  });

  if (firstMatches.length === 1) {
    return { colleague: firstMatches[0], confidence: 'exact' };
  }

  if (firstMatches.length > 1) {
    // Disambiguate by rank, then prefer row that has an email
    const sorted = [...firstMatches].sort((a, b) => {
      const rankDiff =
        rankCompatibilityScore(b.rank, assignment.rank) -
        rankCompatibilityScore(a.rank, assignment.rank);
      if (rankDiff !== 0) return rankDiff;
      return (b.email ? 1 : 0) - (a.email ? 1 : 0);
    });
    return { colleague: sorted[0], confidence: 'exact' };
  }

  // If no exact first-name prefix match but only 1 person has that exact surname,
  // allow partial match only if there is no conflicting first-name prefix (at most 1-char OCR diff).
  if (
    sameLastName.length === 1 &&
    (!pdfFirst || isFirstPrefixCompatible(sameLastName[0].firstName, pdfFirst))
  ) {
    return { colleague: sameLastName[0], confidence: 'partial' };
  }

  // OCR 1-letter surname typo fallback (e.g. ΣΙΑΥΡΙΔΗΣ -> ΣΤΑΥΡΙΔΗΣ, ΜΠΟΥΙΑΣ -> ΜΠΟΥΤΑΣ)
  // only when the first name ALSO matches the colleague.
  if (pdfLast.length >= 5 && pdfFirst.length >= 2) {
    const nearMatches = colleagues.filter((c) => {
      const cLast = normalizeGreek(c.lastName);
      if (cLast.length < 5) return false;
      if (levDistance(cLast, pdfLast) > 1) return false;
      return isFirstPrefixCompatible(c.firstName, pdfFirst);
    });

    if (nearMatches.length === 1) {
      return { colleague: nearMatches[0], confidence: 'partial' };
    }
    if (nearMatches.length > 1) {
      const sorted = [...nearMatches].sort((a, b) => {
        const rankDiff =
          rankCompatibilityScore(b.rank, assignment.rank) -
          rankCompatibilityScore(a.rank, assignment.rank);
        if (rankDiff !== 0) return rankDiff;
        return (b.email ? 1 : 0) - (a.email ? 1 : 0);
      });
      return { colleague: sorted[0], confidence: 'partial' };
    }
  }

  return { colleague: null, confidence: 'none' };
}

export function matchRosterWithColleagues(
  roster: ParsedRoster,
  colleagues: SheetColleague[]
): MatchedRosterEntry[] {
  return roster.assignments.map((assignment) => {
    const { colleague, confidence } = findBestColleagueMatch(assignment, colleagues);

    if (!colleague) {
      return {
        assignment,
        colleague: null,
        matchStatus: 'not_in_sheet',
        matchConfidence: 'none',
        selected: false,
        sendStatus: 'idle',
      };
    }

    const hasEmail = Boolean(colleague.email && colleague.email.includes('@'));
    return {
      assignment,
      colleague,
      matchStatus: hasEmail ? 'matched_with_email' : 'matched_no_email',
      matchConfidence: confidence,
      selected: hasEmail && confidence === 'exact',
      sendStatus: 'idle',
    };
  });
}
