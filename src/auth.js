import crypto from 'node:crypto';

const COOKIE_NAME = 'cal_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

export function timingSafeEqualStrings(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(value);
    }
  }
  return cookies;
}

export function createAdminAuth({ password, cookieSecure = false }) {
  const effectivePassword = password || 'admin123';
  const usingDefaultPassword = !password;
  // Derive an HMAC signing key tied to the active admin password so rotating
  // ADMIN_PASSWORD automatically invalidates previous sessions.
  const signingKey = crypto
    .createHash('sha256')
    .update(`calendar-admin-session-v1:${effectivePassword}`)
    .digest();

  const loginAttempts = new Map();
  const MAX_ATTEMPTS = 10;
  const WINDOW_MS = 10 * 60 * 1000;

  function checkRateLimit(clientKey) {
    const now = Date.now();
    const record = loginAttempts.get(clientKey);
    if (!record || now - record.windowStart > WINDOW_MS) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (record.count >= MAX_ATTEMPTS) {
      const retryAfterSeconds = Math.ceil((WINDOW_MS - (now - record.windowStart)) / 1000);
      return { allowed: false, retryAfterSeconds };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  function recordFailedAttempt(clientKey) {
    const now = Date.now();
    const record = loginAttempts.get(clientKey);
    if (!record || now - record.windowStart > WINDOW_MS) {
      loginAttempts.set(clientKey, { count: 1, windowStart: now });
    } else {
      record.count += 1;
    }
  }

  function clearAttempts(clientKey) {
    loginAttempts.delete(clientKey);
  }

  function verifyPassword(candidate) {
    if (typeof candidate !== 'string' || candidate.length === 0) {
      return false;
    }
    return timingSafeEqualStrings(candidate, effectivePassword);
  }

  function signToken(expSeconds) {
    const payload = `admin.${expSeconds}`;
    const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }

  function verifyToken(token) {
    if (typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'admin') return false;
    const exp = Number(parts[1]);
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
      return false;
    }
    const expected = signToken(exp);
    return timingSafeEqualStrings(token, expected);
  }

  function isAuthenticated(req) {
    const cookies = parseCookies(req.headers.cookie);
    return verifyToken(cookies[COOKIE_NAME]);
  }

  function isHttpsRequest(req) {
    if (cookieSecure) return true;
    const proto = req.headers['x-forwarded-proto'];
    if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
      return true;
    }
    return Boolean(req.socket?.encrypted);
  }

  function buildSessionCookie(req) {
    const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
    const token = signToken(exp);
    const parts = [
      `${COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      `Max-Age=${SESSION_TTL_SECONDS}`,
    ];
    if (isHttpsRequest(req)) {
      parts.push('Secure');
    }
    return parts.join('; ');
  }

  function buildLogoutCookie(req) {
    const parts = [
      `${COOKIE_NAME}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
    ];
    if (isHttpsRequest(req)) {
      parts.push('Secure');
    }
    return parts.join('; ');
  }

  return {
    usingDefaultPassword,
    checkRateLimit,
    recordFailedAttempt,
    clearAttempts,
    verifyPassword,
    isAuthenticated,
    buildSessionCookie,
    buildLogoutCookie,
  };
}
