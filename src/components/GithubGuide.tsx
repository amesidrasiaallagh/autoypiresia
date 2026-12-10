import React, { useState } from 'react';
import { Check, Copy, GitBranch, ShieldCheck, Terminal } from 'lucide-react';

export const GithubGuide: React.FC = () => {
  const [copiedCmd, setCopiedCmd] = useState(false);

  const gitCommands = `git init
git add .
git commit -m "Αρχική έκδοση εφαρμογής Υπηρεσία Αυτόματα"
git branch -M main
git remote add origin https://github.com/<Ο_ΛΟΓΑΡΙΑΣΜΟΣ_ΣΑΣ>/<ΝΕΟ_REPO_ΥΠΗΡΕΣΙΑΣ>.git
git push -u origin main`;

  const copyCommands = async () => {
    await navigator.clipboard.writeText(gitCommands);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  return (
    <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-6">
      <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-800">
          <GitBranch className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Ανέβασμα στο GitHub & Ανεξάρτητη Λειτουργία (Χωρίς Firebase)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Η εφαρμογή δεν χρησιμοποιεί Firebase και είναι 100% αυτόνομη. Αν ανέβει σε ένα νέο,
            ξεχωριστό repository στο GitHub, δεν επηρεάζει καμία άλλη εφαρμογή σας.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            1. Ανέβασμα σε νέο, ανεξάρτητο αποθετήριο GitHub
          </h3>
          <div className="relative rounded-md border border-slate-200 bg-slate-900 p-4 text-slate-100">
            <button
              type="button"
              onClick={copyCommands}
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
            >
              {copiedCmd ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedCmd ? 'Αντιγράφηκε' : 'Αντιγραφή'}
            </button>
            <pre className="overflow-x-auto pr-24 font-mono text-xs leading-relaxed">
              {gitCommands}
            </pre>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            Το <span className="font-mono text-slate-800">.gitignore</span> αποκλείει αυτόματα το{' '}
            <span className="font-mono text-slate-800">.env*</span>, το{' '}
            <span className="font-mono text-slate-800">node_modules/</span> και τυχόν προσωρινά
            αρχεία ρυθμίσεων.
          </p>
        </div>

        <div className="space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            2. Πλήρης απομόνωση & ρυθμίσεις εκτός AI Studio
          </h3>
          <ul className="space-y-3 text-xs leading-relaxed text-slate-600">
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>
                <strong className="text-slate-900">Χωρίς Firebase & χωρίς συγκρούσεις:</strong> Η
                σύνδεση γίνεται απευθείας με Google Identity Services (OAuth 2.0) χωρίς καμία
                βιβλιοθήκη ή βάση Firebase. Δεν μοιράζεται κώδικα, βάση δεδομένων ή πακέτα με άλλα
                GitHub repositories σας.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" />
              <span>
                <strong className="text-slate-900">Μεταβλητές περιβάλλοντος:</strong> Ορίστε το{' '}
                <span className="font-mono text-slate-800">GEMINI_API_KEY</span> στον διακομιστή
                σας (για το σκανάρισμα PDF) και προαιρετικά δικό σας{' '}
                <span className="font-mono text-slate-800">VITE_GOOGLE_CLIENT_ID</span> από το
                Google Cloud Console (με το domain σας στα Authorized JavaScript Origins).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-blue-800" />
              <span>
                <strong className="text-slate-900">Εκκίνηση σε Node.js hosting:</strong> Τρέξτε{' '}
                <span className="font-mono text-slate-800">npm install && npm run build && npm start</span>{' '}
                σε Cloud Run, Render, Railway ή δικό σας server.
              </span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
