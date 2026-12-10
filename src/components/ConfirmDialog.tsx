import React from 'react';
import { AlertTriangle, Mail, Save, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'primary' | 'warning';
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  items = [],
  confirmLabel,
  cancelLabel = 'Ακύρωση',
  variant = 'primary',
  isBusy = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${
                variant === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-blue-200 bg-blue-50 text-blue-800'
              }`}
            >
              {variant === 'warning' ? (
                <AlertTriangle className="h-4 w-4" />
              ) : confirmLabel.includes('Αποστολή') ? (
                <Mail className="h-4 w-4" />
              ) : (
                <Save className="h-4 w-4" />
              )}
            </div>
            <h2
              id="confirm-dialog-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            aria-label="Κλείσιμο"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <p className="text-sm leading-relaxed text-slate-600">{description}</p>

          {items.length > 0 && (
            <div className="max-h-52 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3">
              <ul className="space-y-1.5 text-xs text-slate-700">
                {items.map((item, idx) => (
                  <li key={idx} className="flex items-baseline gap-2">
                    <span className="font-mono text-slate-400">{idx + 1}.</span>
                    <span className="break-all">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/60 px-6 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className="rounded-md bg-blue-800 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isBusy ? 'Εκτέλεση...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
