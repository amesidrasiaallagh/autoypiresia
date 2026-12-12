export interface SheetColleague {
  rowIndex: number; // 1-based sheet row number
  rank: string; // Βαθμός
  lastName: string; // Επώνυμο
  firstName: string; // Όνομα
  email: string; // EMAIL 1ο
  secondaryEmail?: string; // EMAIL 2ο
  customText: string; // ΚΕΙΜΕΝΟ
}

export interface RosterPartner {
  role: string; // e.g., ΟΔ, ΣΥ, ΤΡ
  name: string; // e.g., ΑΝΘ. ΑΘΑΝΑΣΟΠΟΥΛΟΣ ΕΥΘΥΜΙΟΣ
}

export interface RosterAssignment {
  id: string;
  page: number;
  rawEntry: string;
  rank: string;
  lastName: string;
  firstNameAbbrev: string;
  dutyCategory: string; // e.g., ΠΕΡΙΠΟΛΙΚΟ, ΑΚΙΝΗΤΟ, ΟΔΗΓΟΣ ΕΠΟΠΤΗ, ΓΡΑΜΜΑΤΕΙΑ, ΑΔΕΙΑ ΚΑΝΟΝΙΚΗ, ΗΜΕΡΗΣΙΑ ΑΝΑΠΑΥΣΗ, etc.
  dutyType: 'patrol' | 'office' | 'detail' | 'leave';
  center: string; // e.g., Α ΚΕΝΤΡΟ - Δ/ΝΣΗ ΑΣΤΥΝ. ΑΘΗΝΩΝ
  dutyLocation: string; // e.g., ΣΥΝΤΑΓΜΑ, ΟΙΚΙΑ ΠΡΕΣΒΗ ΗΠΑ, ΓΡΑΜΜΑΤΕΙΑ
  callsign: string; // e.g., Α 1-1
  vehicle: string; // e.g., Ε.Α.36918
  role: string; // e.g., Οδηγός (ΟΔ), Συνοδηγός (ΣΥ), Τρίτος (ΤΡ), Υπάλληλος
  partner: string; // e.g., ΑΡΧ/ΚΑΣ ΚΟΚΚΑΛΗΣ ΑΡΓΥ.
  partners?: RosterPartner[];
  shiftHours?: string;
  customSubject?: string;
  customBody?: string;
}

export interface ParsedRoster {
  department: string;
  serviceTitle: string;
  date: string;
  shiftHours: string;
  totalPatrolStaff: number | null;
  totalStations: number | null;
  assignments: RosterAssignment[];
}

export interface MatchedRosterEntry {
  assignment: RosterAssignment;
  colleague: SheetColleague | null;
  matchStatus: 'matched_with_email' | 'matched_no_email' | 'not_in_sheet';
  matchConfidence: 'exact' | 'partial' | 'manual' | 'none';
  selected: boolean;
  sendStatus: 'idle' | 'sending' | 'sent' | 'error';
  sendError?: string;
}
