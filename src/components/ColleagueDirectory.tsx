import React, { useMemo, useState } from 'react';
import { CheckCircle2, Edit3, Mail, Search, AlertCircle } from 'lucide-react';
import { SheetColleague } from '../types';

interface ColleagueDirectoryProps {
  colleagues: SheetColleague[];
  isLoading: boolean;
  sheetTitle: string;
  sheetName: string;
  onRequestSaveRow: (updated: SheetColleague) => void;
}

export const ColleagueDirectory: React.FC<ColleagueDirectoryProps> = ({
  colleagues,
  isLoading,
  sheetTitle,
  sheetName,
  onRequestSaveRow,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'with_email' | 'no_email'>('all');
  const [editingRow, setEditingRow] = useState<SheetColleague | null>(null);

  const hasAnyEmail = (c: SheetColleague) =>
    Boolean((c.email && c.email.includes('@')) || (c.secondaryEmail && c.secondaryEmail.includes('@')));

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    return colleagues.filter((c) => {
      const hasMail = hasAnyEmail(c);
      if (filter === 'with_email' && !hasMail) return false;
      if (filter === 'no_email' && hasMail) return false;
      if (!q) return true;
      return (
        c.lastName.toUpperCase().includes(q) ||
        c.firstName.toUpperCase().includes(q) ||
        c.rank.toUpperCase().includes(q) ||
        c.email.toUpperCase().includes(q) ||
        (c.secondaryEmail || '').toUpperCase().includes(q)
      );
    });
  }, [colleagues, filter, search]);

  const withEmailCount = useMemo(
    () => colleagues.filter((c) => hasAnyEmail(c)).length,
    [colleagues]
  );

  if (isLoading) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  if (colleagues.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
        <Mail className="mx-auto h-8 w-8 text-slate-400" />
        <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
          Δεν έχουν φορτωθεί συνάδελφοι από το Google Sheets
        </h3>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
          Συνδεθείτε με τον λογαριασμό σας Google και πατήστε «Φόρτωση Φύλλου» στην καρτέλα
          «Ροή Εργασίας» για να εμφανιστεί ο κατάλογος προσωπικού.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Κατάλογος Προσωπικού ({sheetTitle || 'Google Sheet'})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Καρτέλα: {sheetName || '-'} · Σύνολο: {colleagues.length} · Με email: {withEmailCount} · Χωρίς email:{' '}
            {colleagues.length - withEmailCount}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Αναζήτηση επωνύμου ή email..."
              className="h-9 w-64 rounded-md border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Όλοι
            </button>
            <button
              type="button"
              onClick={() => setFilter('with_email')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === 'with_email' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Με Email
            </button>
            <button
              type="button"
              onClick={() => setFilter('no_email')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === 'no_email' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Χωρίς Email
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-2.5 font-mono">Γραμμή</th>
                <th className="px-4 py-2.5">Βαθμός</th>
                <th className="px-4 py-2.5">Επώνυμο</th>
                <th className="px-4 py-2.5">Όνομα</th>
                <th className="px-4 py-2.5">Email (1ο / 2ο)</th>
                <th className="px-4 py-2.5">Κείμενο Φύλλου</th>
                <th className="px-4 py-2.5 text-right">Ενέργεια</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((colleague) => {
                const isEditing = editingRow?.rowIndex === colleague.rowIndex;
                return (
                  <tr
                    key={colleague.rowIndex}
                    className="h-11 transition-colors hover:bg-slate-50/70"
                  >
                    <td className="px-4 py-2 font-mono text-xs text-slate-500">
                      {colleague.rowIndex}
                    </td>
                    <td className="px-4 py-2 text-xs font-medium text-slate-700">
                      {colleague.rank || '-'}
                    </td>
                    <td className="px-4 py-2 text-xs font-semibold text-slate-900">
                      {colleague.lastName}
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-800">{colleague.firstName}</td>
                    <td className="px-4 py-2 text-xs">
                      {isEditing ? (
                        <div className="space-y-1">
                          <input
                            type="email"
                            value={editingRow.email}
                            onChange={(e) =>
                              setEditingRow({ ...editingRow, email: e.target.value })
                            }
                            placeholder="EMAIL 1ο"
                            className="h-8 w-56 rounded border border-blue-700 bg-white px-2 font-mono text-xs text-slate-900 focus:outline-none"
                          />
                          <input
                            type="email"
                            value={editingRow.secondaryEmail || ''}
                            onChange={(e) =>
                              setEditingRow({ ...editingRow, secondaryEmail: e.target.value })
                            }
                            placeholder="EMAIL 2ο"
                            className="h-8 w-56 rounded border border-blue-700 bg-white px-2 font-mono text-xs text-slate-900 focus:outline-none"
                          />
                        </div>
                      ) : hasAnyEmail(colleague) ? (
                        <div className="space-y-0.5 font-mono text-emerald-700">
                          {colleague.email && (
                            <div className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              {colleague.email}
                            </div>
                          )}
                          {colleague.secondaryEmail && (
                            <div className="flex items-center gap-1.5 text-slate-700">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                              <span>{colleague.secondaryEmail}</span>
                              <span className="font-sans text-[10px] text-slate-400">(2ο)</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-amber-700">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          Κενό
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-xs text-slate-600">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingRow.customText}
                          onChange={(e) =>
                            setEditingRow({ ...editingRow, customText: e.target.value })
                          }
                          placeholder="Προαιρετικό κείμενο..."
                          className="h-8 w-52 rounded border border-blue-700 bg-white px-2 text-xs text-slate-900 focus:outline-none"
                        />
                      ) : (
                        <span className="line-clamp-1">{colleague.customText || '—'}</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingRow(null)}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Ακύρωση
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onRequestSaveRow(editingRow);
                              setEditingRow(null);
                            }}
                            className="rounded bg-blue-800 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-900"
                          >
                            Αποθήκευση
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setEditingRow({ ...colleague })}
                          className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          <Edit3 className="h-3 w-3" />
                          Επεξεργασία
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
