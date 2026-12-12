import React, { useEffect, useState } from 'react';
import { Mail, RotateCcw, Save, Send, X } from 'lucide-react';
import { MatchedRosterEntry, ParsedRoster } from '../types';
import { EmailTemplateConfig, renderEmailForEntry } from '../lib/gmailService';

interface EmailPreviewModalProps {
  entry: MatchedRosterEntry | null;
  roster: ParsedRoster | null;
  template: EmailTemplateConfig;
  canSend: boolean;
  usePrimaryEmail?: boolean;
  useSecondaryEmail?: boolean;
  onToggleEmailSlot?: (slot: 'primary' | 'secondary') => void;
  onClose: () => void;
  onSendSingle: (entry: MatchedRosterEntry) => void;
  onSaveCustomText?: (
    assignmentId: string,
    customSubject: string,
    customBody: string
  ) => void;
}

export const EmailPreviewModal: React.FC<EmailPreviewModalProps> = ({
  entry,
  roster,
  template,
  canSend,
  usePrimaryEmail = true,
  useSecondaryEmail = true,
  onToggleEmailSlot,
  onClose,
  onSendSingle,
  onSaveCustomText,
}) => {
  const [draftSubject, setDraftSubject] = useState<string>('');
  const [draftBody, setDraftBody] = useState<string>('');
  const [dirty, setDirty] = useState<boolean>(false);

  useEffect(() => {
    if (!entry || !roster) return;
    const { subject, body } = renderEmailForEntry(template, roster, entry);
    setDraftSubject(subject);
    setDraftBody(body);
    setDirty(false);
  }, [entry, roster, template]);

  if (!entry || !roster) return null;

  const primaryEmail =
    entry.colleague?.email && entry.colleague.email.includes('@')
      ? entry.colleague.email.trim()
      : '';
  const secondaryEmail =
    entry.colleague?.secondaryEmail && entry.colleague.secondaryEmail.includes('@')
      ? entry.colleague.secondaryEmail.trim()
      : '';

  const activeRecipients: string[] = [];
  if (primaryEmail && usePrimaryEmail) activeRecipients.push(primaryEmail);
  if (
    secondaryEmail &&
    useSecondaryEmail &&
    !activeRecipients.some((e) => e.toLowerCase() === secondaryEmail.toLowerCase())
  ) {
    activeRecipients.push(secondaryEmail);
  }

  const hasBothEmails = Boolean(primaryEmail && secondaryEmail);
  const recipientEmailText =
    activeRecipients.length > 0
      ? activeRecipients.join(', ')
      : primaryEmail || secondaryEmail
      ? 'Δεν έχει επιλεγεί email παραλήπτη'
      : 'Δεν έχει καταχωρηθεί email';
  const hasSavedOverride = Boolean(
    entry.assignment.customSubject || entry.assignment.customBody
  );

  const handleResetToAuto = () => {
    const baseEntry: MatchedRosterEntry = {
      ...entry,
      assignment: {
        ...entry.assignment,
        customSubject: undefined,
        customBody: undefined,
      },
    };
    const { subject, body } = renderEmailForEntry(template, roster, baseEntry);
    setDraftSubject(subject);
    setDraftBody(body);
    setDirty(false);
    onSaveCustomText?.(entry.assignment.id, '', '');
  };

  const buildUpdatedEntry = (): MatchedRosterEntry => {
    if (!dirty && !hasSavedOverride) return entry;
    return {
      ...entry,
      assignment: {
        ...entry.assignment,
        customSubject: draftSubject,
        customBody: draftBody,
      },
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-preview-title"
    >
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Mail className="h-4 w-4 text-blue-800" />
            <h2
              id="email-preview-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Προεπισκόπηση & Επεξεργασία Email
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Κλείσιμο"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="space-y-2.5 border-b border-slate-200 pb-4 text-sm">
            <div className="flex items-baseline gap-3">
              <span className="w-24 shrink-0 text-xs font-medium text-slate-500">Προς:</span>
              {hasBothEmails && onToggleEmailSlot ? (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-xs text-slate-900">
                    <input
                      type="checkbox"
                      checked={usePrimaryEmail}
                      onChange={() => onToggleEmailSlot('primary')}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                    />
                    <span className={!usePrimaryEmail ? 'text-slate-400 line-through' : ''}>
                      {primaryEmail}
                    </span>
                    <span className="font-sans text-[10px] text-slate-500">(1ο)</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-xs text-slate-900">
                    <input
                      type="checkbox"
                      checked={useSecondaryEmail}
                      onChange={() => onToggleEmailSlot('secondary')}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                    />
                    <span className={!useSecondaryEmail ? 'text-slate-400 line-through' : ''}>
                      {secondaryEmail}
                    </span>
                    <span className="font-sans text-[10px] text-slate-500">(2ο)</span>
                  </label>
                </div>
              ) : (
                <span className="font-mono text-xs text-slate-900">{recipientEmailText}</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <label
                htmlFor="preview-email-subject"
                className="w-24 shrink-0 text-xs font-medium text-slate-500"
              >
                Θέμα:
              </label>
              <input
                id="preview-email-subject"
                type="text"
                value={draftSubject}
                onChange={(e) => {
                  setDraftSubject(e.target.value);
                  setDirty(true);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-800 focus:outline-none"
              />
            </div>
            {entry.assignment.rawEntry && (
              <div className="flex items-baseline gap-3">
                <span className="w-24 shrink-0 text-xs font-medium text-slate-500">
                  Εγγραφή PDF:
                </span>
                <span className="font-mono text-xs text-slate-600">
                  {entry.assignment.rawEntry}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="preview-email-body"
                className="text-xs font-medium text-slate-600"
              >
                Κείμενο μηνύματος (μπορείτε να το τροποποιήσετε ελεύθερα):
              </label>
              {(dirty || hasSavedOverride) && (
                <button
                  type="button"
                  onClick={handleResetToAuto}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
                >
                  <RotateCcw className="h-3 w-3" />
                  Επαναφορά αυτόματου
                </button>
              )}
            </div>
            <textarea
              id="preview-email-body"
              rows={13}
              value={draftBody}
              onChange={(e) => {
                setDraftBody(e.target.value);
                setDirty(true);
              }}
              className="w-full rounded-md border border-slate-300 bg-slate-50 p-3.5 font-sans text-sm leading-relaxed text-slate-800 focus:border-blue-800 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/60 px-6 py-3.5">
          <div>
            {onSaveCustomText && dirty && (
              <button
                type="button"
                onClick={() => {
                  onSaveCustomText(entry.assignment.id, draftSubject, draftBody);
                  setDirty(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-blue-800/30 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-900 transition-colors hover:bg-blue-100 whitespace-nowrap shrink-0"
              >
                <Save className="h-3.5 w-3.5" />
                Αποθήκευση κειμένου
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Κλείσιμο
            </button>
            {activeRecipients.length > 0 && (
              <button
                type="button"
                disabled={!canSend}
                onClick={() => {
                  if (dirty && onSaveCustomText) {
                    onSaveCustomText(entry.assignment.id, draftSubject, draftBody);
                  }
                  onSendSingle(buildUpdatedEntry());
                }}
                className="inline-flex items-center gap-2 rounded-md bg-blue-800 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                Αποστολή σε αυτόν τον παραλήπτη
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
