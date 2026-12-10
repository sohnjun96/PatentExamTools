import { PROTECTED_BUREAU, type Bureau } from '@/app/lib/bureaus';
import { envValue } from '@/app/lib/runtime-env';

export const PRIVATE_WORKSPACE_COOKIE = '__Host-evaluation-session';
export const SESSION_SECONDS = 8 * 60 * 60;
const utf8 = new TextEncoder();

export function isWorkspaceLoginConfigured() {
  return envValue('EVALUATION_WORKSPACE_SESSION_SECRET').length >= 32 && Boolean(envValue('EVALUATION_WORKSPACE_PASSWORD'));
}

async function sessionKey() {
  if (!isWorkspaceLoginConfigured()) return null;
  const secret = envValue('EVALUATION_WORKSPACE_SESSION_SECRET');
  const password = envValue('EVALUATION_WORKSPACE_PASSWORD');
  // Rotating either Worker secret invalidates previously issued sessions.
  return crypto.subtle.importKey('raw', utf8.encode(JSON.stringify([secret, password])),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function verifyWorkspacePassword(password: string) {
  const key = await sessionKey();
  if (!key || !password || password.length > 256) return false;
  const expected = await crypto.subtle.sign('HMAC', key, utf8.encode('password:' + envValue('EVALUATION_WORKSPACE_PASSWORD')));
  return crypto.subtle.verify('HMAC', key, expected, utf8.encode('password:' + password));
}

export async function createWorkspaceSession() {
  const key = await sessionKey();
  if (!key) throw new Error('평가 업무 공간 비밀번호 설정을 확인해 주세요.');
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = expires + '.' + crypto.randomUUID();
  const signature = await crypto.subtle.sign('HMAC', key, utf8.encode('session:' + payload));
  const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
  return payload + '.' + hex;
}

export async function verifyWorkspaceSession(token?: string) {
  const match = token?.match(/^(\d{10})\.([0-9a-f-]{36})\.([0-9a-f]{64})$/);
  if (!match || Number(match[1]) <= Math.floor(Date.now() / 1000)) return false;
  const key = await sessionKey();
  if (!key) return false;
  const signature = Uint8Array.from(match[3].match(/../g)!, pair => parseInt(pair, 16));
  return crypto.subtle.verify('HMAC', key, signature, utf8.encode('session:' + match[1] + '.' + match[2]));
}

export async function canAccessWorkspace(bureau: Bureau | null | undefined, token?: string) {
  return bureau !== PROTECTED_BUREAU || verifyWorkspaceSession(token);
}
