/**
 * OAuth 2.0 (PKCE) client for Google Drive on React Native.
 *
 * Flow:
 *  1. openAuthorizationUrl() builds the consent URL with a random PKCE
 *     verifier/challenge pair and returns it so the UI can open it in an
 *     in-app browser (Custom Tabs on Android).
 *  2. The redirect (lifesnap://oauth/callback?code=...&state=...) is parsed
 *     by parseRedirectUrl().
 *  3. exchangeCodeForTokens() swaps the code + verifier for access/refresh
 *     tokens; tokens are persisted with AsyncStorage.
 *  4. getAccessToken() transparently refreshes the token when it expires.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking } from 'react-native';
import { Buffer } from 'buffer';

declare const process: {
  env: Record<string, string | undefined>;
};

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

export const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.file',
  'openid',
  'email',
  'profile',
].join(' ');

/** Deep-link scheme registered in AndroidManifest / Info.plist. */
export const REDIRECT_URI = 'lifesnap://oauth/callback';

/** Google Calendar scopes + redirect (agenda import feature). */
export const GCAL_SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events',
].join(' ');

export const GCAL_REDIRECT_URI = 'lifesnap://gcal/callback';

const CLIENT_ID =
  process.env.GOOGLE_WEB_CLIENT_ID ?? 'demo-lifesnap-web-client.apps.googleusercontent.com';

const STORAGE_KEYS = {
  tokens: 'lifesnap.drive.tokens',
  pkce: 'lifesnap.drive.pkce',
};

export interface DriveTokens {
  accessToken: string;
  refreshToken?: string;
  /** epoch ms */
  expiresAt: number;
  email?: string;
}

interface PkceState {
  verifier: string;
  state: string;
}

// ---------------------------------------------------------------------------
// PKCE helpers
// ---------------------------------------------------------------------------

function randomUrlSafe(len = 64): string {
  // Simple CSPRNG-backed random bytes via crypto available in RN's Hermes
  // (globalThis.crypto.getRandomValues is polyfilled by react-native-get-random-values
  // or provided natively in newer Hermes builds). Fallback: Math.random (dev only).
  const bytes = new Uint8Array(len);
  if (typeof globalThis !== 'undefined' && (globalThis as any).crypto?.getRandomValues) {
    (globalThis as any).crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return base64UrlEncode(bytes);
}

function base64UrlEncode(data: Uint8Array): string {
  return Buffer.from(data)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** SHA-256 via expo-crypto-style native module is not installed here; we use
 * Google's accepted "plain" method fallback is NOT allowed in production.
 * Instead we rely on the optional peer `@craftzdog/react-native-buffer` + a
 * JS sha256 implementation kept dependency-free below.
 */
async function sha256(ascii: string): Promise<string> {
  // Minimal, dependency-free SHA-256 (input must be ASCII-safe base64url).
  function rightRotate(value: number, amount: number) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words: number[] = [];
  const asciiBitLength = ascii.length * 8;

  let hash = (sha256 as any).h || ((sha256 as any).h = []);
  const k = (sha256 as any).k || ((sha256 as any).k = []);
  let primeCounter = k.length;

  const isComposite: Record<number, number> = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    if (j >> 8) return ''; // ASCII only
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0, 8);
    hash = hash.slice(0, 8);

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] =
                (w[i - 15] =
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) + w[i - 7]) +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function beginAuthorization(): Promise<string> {
  const verifier = randomUrlSafe(64);
  const challenge = base64UrlEncode(hexToBytes(await sha256(verifier)));
  const state = randomUrlSafe(24);
  await AsyncStorage.setItem(
    STORAGE_KEYS.pkce,
    JSON.stringify({ verifier, state } satisfies PkceState),
  );

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: DRIVE_SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    access_type: 'offline',
    prompt: 'consent',
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

export interface RedirectParams {
  code?: string;
  state?: string;
  error?: string;
}

/** Parse a deep-link like lifesnap://oauth/callback?code=..&state=.. */
export function parseRedirectUrl(url: string): RedirectParams {
  const qIndex = url.indexOf('?');
  const query = qIndex >= 0 ? url.slice(qIndex + 1) : '';
  const p = new URLSearchParams(query);
  return { code: p.get('code') ?? undefined, state: p.get('state') ?? undefined, error: p.get('error') ?? undefined };
}

export async function completeAuthorization(redirectUrl: string): Promise<DriveTokens> {
  const storedRaw = await AsyncStorage.getItem(STORAGE_KEYS.pkce);
  if (!storedRaw) throw new Error('No pending Drive authorization');
  const stored = JSON.parse(storedRaw) as PkceState;
  const params = parseRedirectUrl(redirectUrl);
  if (params.error) throw new Error(`Drive authorization denied: ${params.error}`);
  if (!params.code) throw new Error('Drive callback missing authorization code');
  if (params.state !== stored.state) throw new Error('Drive callback state mismatch');

  const body = new URLSearchParams({
    code: params.code,
    client_id: CLIENT_ID,
    grant_type: 'authorization_code',
    redirect_uri: REDIRECT_URI,
    code_verifier: stored.verifier,
  });
  const resp = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!resp.ok) throw new Error(`Token exchange failed (${resp.status})`);
  const json = (await resp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    id_token?: string;
  };

  const tokens: DriveTokens = {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
    email: decodeIdTokenEmail(json.id_token),
  };
  await saveTokens(tokens);
  await AsyncStorage.removeItem(STORAGE_KEYS.pkce);
  return tokens;
}

function decodeIdTokenEmail(idToken?: string): string | undefined {
  if (!idToken) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64').toString('utf8'));
    return typeof payload.email === 'string' ? payload.email : undefined;
  } catch {
    return undefined;
  }
}

async function saveTokens(tokens: DriveTokens): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEYS.tokens, JSON.stringify(tokens));
}

export async function loadTokens(): Promise<DriveTokens | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS.tokens);
  return raw ? (JSON.parse(raw) as DriveTokens) : null;
}

export async function clearTokens(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEYS.tokens);
  await AsyncStorage.removeItem(STORAGE_KEYS.pkce);
}

/** Returns a valid access token, refreshing when close to expiry. */
export async function getAccessToken(): Promise<string> {
  const tokens = await loadTokens();
  if (!tokens) throw new Error('Google account not connected');
  if (Date.now() < tokens.expiresAt) return tokens.accessToken;
  if (!tokens.refreshToken) {
    await clearTokens();
    throw new Error('Session expired, please reconnect your Google account');
  }
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token',
  });
  const resp = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!resp.ok) {
    await clearTokens();
    throw new Error(`Token refresh failed (${resp.status})`);
  }
  const json = (await resp.json()) as { access_token: string; expires_in: number };
  const refreshed: DriveTokens = {
    ...tokens,
    accessToken: json.access_token,
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
  };
  await saveTokens(refreshed);
  return refreshed.accessToken;
}

/** Listen for the oauth deep link callback (Android custom tabs redirect). */
export function subscribeToRedirects(handler: (url: string) => void): () => void {
  const sub = Linking.addEventListener('url', ({ url }) => {
    if (url.startsWith(REDIRECT_URI) || url.startsWith(GCAL_REDIRECT_URI)) handler(url);
  });
  return () => sub.remove();
}

// ---------------------------------------------------------------------------
// Google Calendar (agenda import) — same PKCE flow, different scopes/redirect
// ---------------------------------------------------------------------------

const GCAL_STORAGE_KEYS = {
  tokens: 'lifesnap.gcal.tokens',
  pkce: 'lifesnap.gcal.pkce',
};

export async function beginGcalAuthorization(): Promise<string> {
  const verifier = randomUrlSafe(64);
  const challenge = base64UrlEncode(hexToBytes(await sha256(verifier)));
  const state = randomUrlSafe(24);
  await AsyncStorage.setItem(
    GCAL_STORAGE_KEYS.pkce,
    JSON.stringify({ verifier, state } satisfies PkceState),
  );

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: GCAL_REDIRECT_URI,
    response_type: 'code',
    scope: GCAL_SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    access_type: 'offline',
    prompt: 'consent',
  });
  return `${AUTH_ENDPOINT}?${params.toString()}`;
}

export async function completeGcalAuthorization(redirectUrl: string): Promise<DriveTokens> {
  const storedRaw = await AsyncStorage.getItem(GCAL_STORAGE_KEYS.pkce);
  if (!storedRaw) throw new Error('No pending Google Calendar authorization');
  const pkce = JSON.parse(storedRaw) as PkceState;
  const { code, state, error } = parseRedirectUrl(redirectUrl);
  if (error) throw new Error(`Authorization denied: ${error}`);
  if (!code || state !== pkce.state) throw new Error('Invalid callback (state mismatch)');

  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: GCAL_REDIRECT_URI,
    grant_type: 'authorization_code',
    code,
    code_verifier: pkce.verifier,
  });
  const resp = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!resp.ok) throw new Error(`Token exchange failed (${resp.status})`);
  const json = (await resp.json()) as {
    access_token: string;
    expires_in: number;
    refresh_token?: string;
  };
  const tokens: DriveTokens = {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
  };
  await AsyncStorage.setItem(GCAL_STORAGE_KEYS.tokens, JSON.stringify(tokens));
  await AsyncStorage.removeItem(GCAL_STORAGE_KEYS.pkce);
  return tokens;
}

export async function loadGcalTokens(): Promise<DriveTokens | null> {
  const raw = await AsyncStorage.getItem(GCAL_STORAGE_KEYS.tokens);
  return raw ? (JSON.parse(raw) as DriveTokens) : null;
}

export async function clearGcalTokens(): Promise<void> {
  await AsyncStorage.removeItem(GCAL_STORAGE_KEYS.tokens);
  await AsyncStorage.removeItem(GCAL_STORAGE_KEYS.pkce);
}

/** Returns a valid Google Calendar access token, refreshing when needed. */
export async function getGcalAccessToken(): Promise<string> {
  const tokens = await loadGcalTokens();
  if (!tokens) throw new Error('Google Agenda not connected');
  if (Date.now() < tokens.expiresAt) return tokens.accessToken;
  if (!tokens.refreshToken) {
    await clearGcalTokens();
    throw new Error('Session expired, please reconnect Google Agenda');
  }
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token',
  });
  const resp = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!resp.ok) {
    await clearGcalTokens();
    throw new Error(`Token refresh failed (${resp.status})`);
  }
  const json = (await resp.json()) as { access_token: string; expires_in: number };
  const refreshed: DriveTokens = {
    ...tokens,
    accessToken: json.access_token,
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
  };
  await AsyncStorage.setItem(GCAL_STORAGE_KEYS.tokens, JSON.stringify(refreshed));
  return refreshed.accessToken;
}
