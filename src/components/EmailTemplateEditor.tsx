import React from 'react';
import { RotateCcw, Plus } from 'lucide-react';
import {
  DEFAULT_EMAIL_TEMPLATE,
  EmailTemplateConfig,
  renderEmailForEntry,
  TEMPLATE_PLACEHOLDERS,
} from '../lib/gmailService';
import { MatchedRosterEntry, ParsedRoster } from '../types';

interface EmailTemplateEditorProps {
  template: EmailTemplateConfig;
  onChange: (next: EmailTemplateConfig) => void;
  sampleEntry: MatchedRosterEntry | null;
  roster: ParsedRoster | null;
}

const FALLBACK_ROSTER: ParsedRoster = {
  department: "Δ/ΝΣΗ ΑΜΕΣΗΣ ΔΡΑΣΗΣ ΑΤΤΙΚΗΣ - Α' ΥΠΟΔΙΕΥΘΥΝΣΗ ΑΜΕΣΗΣ ΕΠΕΜΒΑΣΗΣ",
  serviceTitle: 'ΥΠΗΡΕΣΙΑ - Α ΑΛΛΑΓΗ ΠΕΡΙΠΟΛΙΚΩΝ',
  date: '8/12/2026',
  shiftHours: '21:00-05:30',
  totalPatrolStaff: 80,
  totalStations: 40,
  assignments: [],
};

const FALLBACK_ENTRY: MatchedRosterEntry = {
  assignment: {
    id: 'preview-1',
    page: 2,
    rawEntry: 'ΟΔ-ΑΡΧ/ΚΑΣ ΔΕΛΗΣΤΑΘΗΣ ΑΛΕΞ.',
    rank: 'ΑΡΧ/ΚΑΣ',
    lastName: 'ΔΕΛΗΣΤΑΘΗΣ',
    firstNameAbbrev: 'ΑΛΕΞ.',
    dutyCategory: 'ΤΟΜΕΑΣ',
    dutyType: 'patrol',
    center: 'Α ΚΕΝΤΡΟ - Δ/ΝΣΗ ΑΣΤΥΝ. ΑΘΗΝΩΝ',
    dutyLocation: 'ΣΥΝΤΑΓΜΑ',
    callsign: 'Α 1-1',
    vehicle: 'Ε.Α.36918',
    role: 'Οδηγός (ΟΔ)',
    partner: 'ΑΡΧ/ΚΑΣ ΚΟΚΚΑΛΗΣ ΑΡΓΥ.',
  },
  colleague: {
    rowIndex: 28,
    rank: 'ΑΡΧ.',
    lastName: 'ΔΕΛΗΣΤΑΘΗΣ',
    firstName: 'ΑΛΕΞΑΝΔΡΟΣ',
    email: 'example@domain.gr',
    customText: 'Προσοχή στην έγκαιρη παραλαβή οχήματος.',
  },
  matchStatus: 'matched_with_email',
  matchConfidence: 'exact',
  selected: true,
  sendStatus: 'idle',
};

export const EmailTemplateEditor: React.FC<EmailTemplateEditorProps> = ({
  template,
  onChange,
  sampleEntry,
  roster,
}) => {
  const previewRoster = roster || FALLBACK_ROSTER;
  const previewEntry = sampleEntry || FALLBACK_ENTRY;
  const rendered = renderEmailForEntry(template, previewRoster, previewEntry);

  const insertToken = (token: string) => {
    onChange({
      ...template,
      bodyTemplate: `${template.bodyTemplate}${template.bodyTemplate.endsWith(' ') || template.bodyTemplate.endsWith('\n') ? '' : ' '}${token}`,
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Πρότυπο Κειμένου Email
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Προσαρμόστε το θέμα και το σώμα του μηνύματος. Οι αλλαγές αποθηκεύονται αυτόματα στον
              φυλλομετρητή σας.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange(DEFAULT_EMAIL_TEMPLATE)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Επαναφορά προεπιλογής
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="email-subject-template"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Θέμα Email (Subject)
            </label>
            <input
              id="email-subject-template"
              type="text"
              value={template.subjectTemplate}
              onChange={(e) => onChange({ ...template, subjectTemplate: e.target.value })}
              className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="email-body-template"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Κείμενο Μηνύματος
            </label>
            <textarea
              id="email-body-template"
              rows={12}
              value={template.bodyTemplate}
              onChange={(e) => onChange({ ...template, bodyTemplate: e.target.value })}
              className="w-full rounded-md border border-slate-300 bg-white p-3 font-sans text-sm leading-relaxed text-slate-900 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700">
              Διαθέσιμες Μεταβλητές (κλικ για εισαγωγή στο κείμενο)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_PLACEHOLDERS.map((item) => (
                <button
                  key={item.token}
                  type="button"
                  onClick={() => insertToken(item.token)}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-900 whitespace-nowrap shrink-0"
                  title={item.token}
                >
                  <Plus className="h-3 w-3 text-slate-400" />
                  <span>{item.label}</span>
                  <span className="font-mono text-[11px] text-slate-400">{item.token}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-5">
        <div className="border-b border-slate-200 pb-4">
          <h3 className="font-display text-base font-semibold text-slate-900">
            Ζωντανή Προεπισκόπηση
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {sampleEntry
              ? `Με πραγματικά στοιχεία από το PDF: ${previewEntry.assignment.lastName} ${previewEntry.assignment.firstNameAbbrev}`
              : 'Ενδεικτική προβολή με τυπικά στοιχεία υπηρεσίας'}
          </p>
        </div>

        <div className="space-y-3 text-sm">
          <div>
            <span className="text-xs font-medium text-slate-500">Προς: </span>
            <span className="font-mono text-xs text-slate-800">
              {previewEntry.colleague?.email || 'example@domain.gr'}
            </span>
          </div>
          <div>
            <span className="text-xs font-medium text-slate-500">Θέμα: </span>
            <span className="font-semibold text-slate-900">{rendered.subject}</span>
          </div>
          <pre className="min-h-[280px] whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-4 font-sans text-sm leading-relaxed text-slate-800">
            {rendered.body}
          </pre>
        </div>
      </div>
    </div>
  );
};
