// Quem pode falar com o servidor. Sem senha, só o próprio computador; com APP_PASSWORD, só quem fez login.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getSetting, setSetting } from './db.js';

const COOKIE = 'italiano500';
const DAYS = 90;
const MAX_TRIES = 10;
const WINDOW_MS = 15 * 60_000;

export function createAuth(password) {
  if (!password) return null;
  let secret = getSetting('auth_secret');
  if (!secret) { secret = randomBytes(32).toString('hex'); setSetting('auth_secret', secret); }
  const key = scryptSync(password, secret, 32); // trocar a senha derruba todos os logins
  const sign = (exp) => createHmac('sha256', key).update(String(exp)).digest('base64url');
  const sha = (s) => createHash('sha256').update(s).digest();
  const same = (a, b) => timingSafeEqual(sha(a), sha(b));
  const tries = new Map(); // ip → { n, until }

  return {
    isLogged(req) {
      const token = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
      const [exp, mac] = (token ?? '').split('.');
      return !!mac && Number(exp) > Date.now() && same(mac, sign(exp));
    },
    /** Devolve o cabeçalho Set-Cookie, ou lança erro. */
    login(req, attempt) {
      const ip = req.socket.remoteAddress;
      const now = Date.now();
      for (const [k, v] of tries) if (v.until < now) tries.delete(k);
      const t = tries.get(ip) ?? { n: 0, until: now + WINDOW_MS };
      if (t.n >= MAX_TRIES) throw Object.assign(new Error('muitas tentativas: espere 15 minutos'), { status: 429 });
      if (!same(String(attempt ?? ''), password)) {
        tries.set(ip, { ...t, n: t.n + 1 });
        throw Object.assign(new Error('senha incorreta'), { status: 401 });
      }
      tries.delete(ip);
      const exp = now + DAYS * 864e5;
      const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
      return `${COOKIE}=${exp}.${sign(exp)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}${secure ? '; Secure' : ''}`;
    },
  };
}

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
export const isLoopback = (host) => LOCAL.has(host) || host === '::1';
/** Sem senha, só aceita o endereço local no Host: barra sites que apontam o próprio domínio para 127.0.0.1. */
export const isLocalHost = (req) => LOCAL.has((req.headers.host ?? '').replace(/:\d+$/, ''));
