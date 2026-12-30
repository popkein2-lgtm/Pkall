const AUTH_TOKEN_KEY = 'pkall-auth-token';
const ACCOUNT_VAULT_KEY = 'pkall-account-vault';
const MAX_VAULT_ENTRIES = 12;

interface AccountVaultEntry {
  id: string;
  username: string;
  proof: string;
  updatedAt: number;
}

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function readAccountVault(): AccountVaultEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ACCOUNT_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is AccountVaultEntry =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof (entry as AccountVaultEntry).id === 'string' &&
          typeof (entry as AccountVaultEntry).username === 'string' &&
          typeof (entry as AccountVaultEntry).proof === 'string'
      )
      .slice(0, MAX_VAULT_ENTRIES);
  } catch {
    return [];
  }
}

function saveAccountProof(user: { id?: string; username?: string; isAdmin?: boolean }, proof: string): void {
  if (typeof window === 'undefined' || !proof || user.isAdmin || !user.id || !user.username) {
    return;
  }
  try {
    const current = readAccountVault().filter(
      (item) =>
        item.id !== user.id &&
        item.username.toLowerCase() !== user.username!.toLowerCase()
    );
    const next: AccountVaultEntry[] = [
      {
        id: user.id,
        username: user.username,
        proof,
        updatedAt: Date.now(),
      },
      ...current,
    ].slice(0, MAX_VAULT_ENTRIES);
    window.localStorage.setItem(ACCOUNT_VAULT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function decodeTokenSubject(token: string | null): string | null {
  if (!token) return null;
  try {
    const part = token.split('.')[0];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const decoded = JSON.parse(atob(padded)) as { sub?: unknown };
    return typeof decoded?.sub === 'string' ? decoded.sub : null;
  } catch {
    return null;
  }
}

let authToken: string | null = readStoredToken();

export function setAuthToken(token: string | null): void {
  authToken = token;
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
}

export function getAuthToken(): string | null {
  if (!authToken) {
    authToken = readStoredToken();
  }
  return authToken;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const activeToken = getAuthToken();
  if (activeToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }

  let bodyToSend = options.body;
  if (path === '/api/auth/login' && typeof options.body === 'string') {
    const vault = readAccountVault();
    if (vault.length > 0) {
      try {
        const parsedBody = JSON.parse(options.body) as Record<string, unknown>;
        if (parsedBody && typeof parsedBody === 'object' && !parsedBody.accountProofs) {
          parsedBody.accountProofs = vault.map((entry) => entry.proof);
          bodyToSend = JSON.stringify(parsedBody);
        }
      } catch {
        // Leave original body untouched
      }
    }
  }

  if (
    activeToken &&
    path.startsWith('/api/') &&
    path !== '/api/auth/login' &&
    path !== '/api/auth/register' &&
    path !== '/api/auth/google' &&
    !headers.has('X-PK-Account-Proof')
  ) {
    const sub = decodeTokenSubject(activeToken);
    if (sub) {
      const matched = readAccountVault().find((entry) => entry.id === sub);
      if (matched?.proof) {
        headers.set('X-PK-Account-Proof', matched.proof);
      }
    }
  }

  const response = await fetch(path, {
    ...options,
    headers,
    body: bodyToSend,
  });
  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await response.json().catch(() => ({})) : {};
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/google') {
      // Only clear stored token when the session itself is unauthorized
      if (path === '/api/auth/me') {
        setAuthToken(null);
      }
    }
    if (!isJson && contentType.includes('text/html')) {
      throw new Error('Server API is unreachable right now. Please redeploy with Netlify Functions enabled.');
    }
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  if (!isJson && path.startsWith('/api/')) {
    throw new Error('Server API returned an invalid response. Please check your deployment settings.');
  }
  if (
    isJson &&
    data &&
    typeof data === 'object' &&
    typeof (data as { accountProof?: unknown }).accountProof === 'string' &&
    (data as { user?: { id?: string; username?: string; isAdmin?: boolean } }).user
  ) {
    saveAccountProof(
      (data as { user: { id?: string; username?: string; isAdmin?: boolean } }).user,
      (data as { accountProof: string }).accountProof
    );
  }
  return data as T;
}
