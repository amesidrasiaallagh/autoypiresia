export interface GoogleUser {
  email: string;
  name?: string;
}

export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
];

const DEFAULT_GOOGLE_CLIENT_ID =
  '889941324120-nkflp0m05lromdt04mkq5j2ikenb64n5.apps.googleusercontent.com';
const GMAIL_HINT_STORAGE_KEY = 'ypiresia_gmail_hint_v1';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; login_hint?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GoogleTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GoogleTokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

// Strictly in-memory token cache (never stored in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let tokenExpiresAt = 0;
let cachedUserEmail: string | null = null;

function getSavedGmailHint(): string {
  try {
    return (localStorage.getItem(GMAIL_HINT_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

function saveGmailHint(email: string): void {
  try {
    if (email && email.includes('@')) {
      localStorage.setItem(GMAIL_HINT_STORAGE_KEY, email.trim());
    } else {
      localStorage.removeItem(GMAIL_HINT_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function getClientId(): string {
  const envClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  return envClientId || DEFAULT_GOOGLE_CLIENT_ID;
}

async function ensureGisLoaded(): Promise<void> {
  if (window.google?.accounts?.oauth2) return;

  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      const started = Date.now();
      const poll = () => {
        if (window.google?.accounts?.oauth2) {
          resolve();
        } else if (Date.now() - started > 20000) {
          reject(new Error('Αδυναμία φόρτωσης της υπηρεσίας σύνδεσης Google (GIS).'));
        } else {
          setTimeout(poll, 100);
        }
      };
      poll();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Αδυναμία φόρτωσης της υπηρεσίας σύνδεσης Google (GIS).'));
    document.head.appendChild(script);
  });
}

export const initAuth = (
  onAuthSuccess?: (user: GoogleUser, token: string) => void,
  onAuthFailure?: (user: GoogleUser | null) => void
) => {
  if (cachedAccessToken && Date.now() < tokenExpiresAt) {
    onAuthSuccess?.(
      { email: cachedUserEmail || getSavedGmailHint() || 'Λογαριασμός Google' },
      cachedAccessToken
    );
  } else {
    cachedAccessToken = null;
    onAuthFailure?.(null);
  }
  return () => {};
};

export const googleSignIn = async (
  options: { forceSelectAccount?: boolean } = {}
): Promise<{ user: GoogleUser; accessToken: string }> => {
  await ensureGisLoaded();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Η υπηρεσία Google Identity Services δεν είναι διαθέσιμη.');
  }

  const savedHint = options.forceSelectAccount ? '' : getSavedGmailHint();

  const accessToken = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const tokenClient = oauth2.initTokenClient({
      client_id: getClientId(),
      scope: SCOPES.join(' '),
      callback: (resp: GoogleTokenResponse) => {
        if (settled) return;
        settled = true;
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description ||
                resp.error ||
                'Δεν ολοκληρώθηκε η εξουσιοδότηση από την Google.'
            )
          );
          return;
        }
        const expiresSec = Number(resp.expires_in) || 3500;
        tokenExpiresAt = Date.now() + (expiresSec - 60) * 1000;
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        reject(
          new Error(
            err?.message ||
              'Το παράθυρο σύνδεσης Google έκλεισε ή απορρίφθηκε.'
          )
        );
      },
    });

    if (options.forceSelectAccount || !savedHint) {
      tokenClient.requestAccessToken({ prompt: 'select_account' });
    } else {
      tokenClient.requestAccessToken({ prompt: '', login_hint: savedHint });
    }
  });

  cachedAccessToken = accessToken;

  let user: GoogleUser = { email: savedHint || 'Συνδεδεμένος λογαριασμός Google' };
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.email) {
        user = { email: data.email, name: data.name };
        cachedUserEmail = data.email;
        saveGmailHint(data.email);
      }
    }
  } catch {
    // Ignore optional userinfo errors
  }

  return { user, accessToken };
};

export const getAccessToken = (): string | null => {
  if (!cachedAccessToken || Date.now() >= tokenExpiresAt) {
    cachedAccessToken = null;
    return null;
  }
  return cachedAccessToken;
};

export const getSavedHintEmail = (): string => {
  return cachedUserEmail || getSavedGmailHint();
};

export const clearAccessToken = (clearHint = false): void => {
  cachedAccessToken = null;
  tokenExpiresAt = 0;
  cachedUserEmail = null;
  if (clearHint) {
    saveGmailHint('');
  }
};

export const logout = async (): Promise<void> => {
  const tokenToRevoke = cachedAccessToken;
  clearAccessToken(true);
  if (tokenToRevoke && window.google?.accounts?.oauth2) {
    await new Promise<void>((resolve) => {
      window.google!.accounts!.oauth2!.revoke(tokenToRevoke, () => resolve());
    });
  }
};
