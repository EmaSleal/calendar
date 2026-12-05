import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdminAuth } from './auth.js';
import { daysBetweenIso, isDateInRange, isValidIsoDate } from './dates.js';
import { cleanDisplayName, createStorage } from './storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MAX_BODY_BYTES = 64 * 1024;
const MAX_RANGE_DAYS = 365;
const EVENT_ID_PATTERN = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function sendFile(res, filePath, cacheControl = 'no-cache') {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, content) => {
    if (err) {
      sendJson(res, 404, { error: 'Archivo no encontrado' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(content);
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        const err = new Error('El cuerpo de la petición es demasiado grande');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('Se esperaba un objeto JSON válido');
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error('JSON inválido');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', reject);
  });
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function validateEventInput(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';
  const endDate = typeof body.endDate === 'string' ? body.endDate.trim() : '';
  const votingOpen = body.votingOpen !== undefined ? Boolean(body.votingOpen) : true;
  const active = body.active !== undefined ? Boolean(body.active) : true;
  const finalDateRaw = typeof body.finalDate === 'string' ? body.finalDate.trim() : '';
  const finalDate = finalDateRaw || null;

  if (!title) {
    return { error: 'El título del evento es obligatorio' };
  }
  if (title.length > 120) {
    return { error: 'El título no puede superar 120 caracteres' };
  }
  if (description.length > 600) {
    return { error: 'La descripción no puede superar 600 caracteres' };
  }
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return { error: 'Las fechas de inicio y fin deben ser válidas (AAAA-MM-DD)' };
  }
  const span = daysBetweenIso(startDate, endDate);
  if (span < 0) {
    return { error: 'La fecha de fin debe ser igual o posterior a la de inicio' };
  }
  if (span > MAX_RANGE_DAYS) {
    return { error: `El rango máximo permitido es de ${MAX_RANGE_DAYS} días` };
  }
  if (finalDate) {
    if (!isValidIsoDate(finalDate)) {
      return { error: 'La fecha elegida final no es válida' };
    }
    if (!isDateInRange(finalDate, startDate, endDate)) {
      return { error: 'La fecha elegida final debe estar dentro del rango del evento' };
    }
  }

  return {
    data: { title, description, startDate, endDate, votingOpen, active, finalDate },
  };
}

const PUBLIC_EVENT_RE = new RegExp(`^/api/events/(${EVENT_ID_PATTERN})$`);
const PUBLIC_VOTES_RE = new RegExp(`^/api/events/(${EVENT_ID_PATTERN})/votes$`);
const ADMIN_EVENT_RE = new RegExp(`^/api/admin/events/(${EVENT_ID_PATTERN})$`);
const ADMIN_PARTICIPANT_RE = new RegExp(
  `^/api/admin/events/(${EVENT_ID_PATTERN})/participants/(\\d+)$`
);
const ADMIN_RESET_VOTES_RE = new RegExp(`^/api/admin/events/(${EVENT_ID_PATTERN})/reset-votes$`);
const EVENT_PAGE_RE = new RegExp(`^/evento/(${EVENT_ID_PATTERN})/?$`);

export async function createApp(options = {}) {
  const dataDir = options.dataDir || path.resolve(ROOT_DIR, process.env.DATA_DIR || './data');
  const adminPassword = options.adminPassword ?? process.env.ADMIN_PASSWORD ?? '';
  const cookieSecure =
    options.cookieSecure ?? String(process.env.COOKIE_SECURE || '').toLowerCase() === 'true';

  const storage = await createStorage(dataDir);
  const auth = createAdminAuth({ password: adminPassword, cookieSecure });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const { pathname } = url;
      const method = (req.method || 'GET').toUpperCase();

      // Healthcheck
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ok: true, storage: storage.kind });
        return;
      }

      // Public list of active events for Home dashboard
      if (method === 'GET' && pathname === '/api/events') {
        const events = storage.listEvents({ activeOnly: true });
        sendJson(res, 200, { events });
        return;
      }

      // Public single event state
      const publicEventMatch = pathname.match(PUBLIC_EVENT_RE);
      if (method === 'GET' && publicEventMatch) {
        const eventId = publicEventMatch[1];
        const state = storage.getEventState(eventId);
        if (!state) {
          sendJson(res, 404, { error: 'Evento no encontrado' });
          return;
        }
        sendJson(res, 200, state);
        return;
      }

      // Save participant availability for an event
      const publicVotesMatch = pathname.match(PUBLIC_VOTES_RE);
      if (method === 'PUT' && publicVotesMatch) {
        const eventId = publicVotesMatch[1];
        const event = storage.getEventRow(eventId);
        if (!event) {
          sendJson(res, 404, { error: 'Evento no encontrado' });
          return;
        }
        if (!event.votingOpen) {
          sendJson(res, 403, { error: 'La votación está cerrada en este momento' });
          return;
        }

        const body = await readJsonBody(req);
        const rawName = typeof body.name === 'string' ? cleanDisplayName(body.name) : '';
        if (!rawName) {
          sendJson(res, 400, { error: 'Por favor escribe tu nombre' });
          return;
        }
        if (rawName.length > 60) {
          sendJson(res, 400, { error: 'El nombre no puede superar 60 caracteres' });
          return;
        }
        if (!Array.isArray(body.dates)) {
          sendJson(res, 400, { error: 'Se esperaba una lista de fechas' });
          return;
        }

        const uniqueDates = new Set();
        for (const item of body.dates) {
          if (!isValidIsoDate(item)) {
            sendJson(res, 400, { error: `Fecha inválida: ${String(item)}` });
            return;
          }
          if (!isDateInRange(item, event.startDate, event.endDate)) {
            sendJson(res, 400, {
              error: `La fecha ${item} está fuera del rango del evento (${event.startDate} a ${event.endDate})`,
            });
            return;
          }
          uniqueDates.add(item);
        }

        const sortedDates = Array.from(uniqueDates).sort();
        const result = storage.saveParticipantVotes(eventId, rawName, sortedDates);
        sendJson(res, 200, result);
        return;
      }

      // Admin session check
      if (method === 'GET' && pathname === '/api/admin/session') {
        sendJson(res, 200, {
          authenticated: auth.isAuthenticated(req),
          usingDefaultPassword: auth.usingDefaultPassword,
        });
        return;
      }

      // Admin login
      if (method === 'POST' && pathname === '/api/admin/login') {
        const clientIp = getClientIp(req);
        const limit = auth.checkRateLimit(clientIp);
        if (!limit.allowed) {
          sendJson(
            res,
            429,
            {
              error: `Demasiados intentos. Intenta de nuevo en ${limit.retryAfterSeconds} segundos.`,
            },
            { 'Retry-After': String(limit.retryAfterSeconds) }
          );
          return;
        }

        const body = await readJsonBody(req);
        if (!auth.verifyPassword(body.password)) {
          auth.recordFailedAttempt(clientIp);
          sendJson(res, 401, { error: 'Contraseña incorrecta' });
          return;
        }

        auth.clearAttempts(clientIp);
        sendJson(
          res,
          200,
          { authenticated: true, usingDefaultPassword: auth.usingDefaultPassword },
          { 'Set-Cookie': auth.buildSessionCookie(req) }
        );
        return;
      }

      // Admin logout
      if (method === 'POST' && pathname === '/api/admin/logout') {
        sendJson(
          res,
          200,
          { authenticated: false },
          { 'Set-Cookie': auth.buildLogoutCookie(req) }
        );
        return;
      }

      // Protected admin endpoints
      if (pathname.startsWith('/api/admin/')) {
        if (!auth.isAuthenticated(req)) {
          sendJson(res, 401, { error: 'No autorizado. Inicia sesión en /admin.' });
          return;
        }

        // List all events (active + archived)
        if (method === 'GET' && pathname === '/api/admin/events') {
          sendJson(res, 200, { events: storage.listEvents({ activeOnly: false }) });
          return;
        }

        // Create new event
        if (method === 'POST' && pathname === '/api/admin/events') {
          const body = await readJsonBody(req);
          const validated = validateEventInput(body);
          if (validated.error) {
            sendJson(res, 400, { error: validated.error });
            return;
          }
          const created = storage.createEvent(validated.data);
          sendJson(res, 201, created);
          return;
        }

        // Update / delete specific event
        const adminEventMatch = pathname.match(ADMIN_EVENT_RE);
        if (adminEventMatch) {
          const eventId = adminEventMatch[1];

          if (method === 'PUT') {
            const body = await readJsonBody(req);
            const validated = validateEventInput(body);
            if (validated.error) {
              sendJson(res, 400, { error: validated.error });
              return;
            }
            const updated = storage.updateEvent(eventId, validated.data);
            if (!updated) {
              sendJson(res, 404, { error: 'Evento no encontrado' });
              return;
            }
            sendJson(res, 200, updated);
            return;
          }

          if (method === 'DELETE') {
            const deleted = storage.deleteEvent(eventId);
            if (!deleted) {
              sendJson(res, 404, { error: 'Evento no encontrado' });
              return;
            }
            sendJson(res, 200, { deleted: true, events: storage.listEvents({ activeOnly: false }) });
            return;
          }
        }

        // Delete participant from event
        const adminParticipantMatch = pathname.match(ADMIN_PARTICIPANT_RE);
        if (method === 'DELETE' && adminParticipantMatch) {
          const eventId = adminParticipantMatch[1];
          const participantId = Number(adminParticipantMatch[2]);
          const result = storage.deleteParticipant(eventId, participantId);
          if (!result.state) {
            sendJson(res, 404, { error: 'Evento no encontrado' });
            return;
          }
          if (!result.deleted) {
            sendJson(res, 404, { error: 'Participante no encontrado' });
            return;
          }
          sendJson(res, 200, result.state);
          return;
        }

        // Reset votes for event
        const adminResetMatch = pathname.match(ADMIN_RESET_VOTES_RE);
        if (method === 'POST' && adminResetMatch) {
          const eventId = adminResetMatch[1];
          const state = storage.resetVotes(eventId);
          if (!state) {
            sendJson(res, 404, { error: 'Evento no encontrado' });
            return;
          }
          sendJson(res, 200, state);
          return;
        }

        sendJson(res, 404, { error: 'Ruta de administración no encontrada' });
        return;
      }

      // Frontend routes
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
        return;
      }

      if (method === 'GET' && (EVENT_PAGE_RE.test(pathname) || pathname.startsWith('/evento/'))) {
        sendFile(res, path.join(PUBLIC_DIR, 'evento.html'));
        return;
      }

      if (method === 'GET' && (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html')) {
        sendFile(res, path.join(PUBLIC_DIR, 'admin.html'));
        return;
      }

      // Static assets from public/
      if (method === 'GET') {
        const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
        const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
        if (resolved.startsWith(PUBLIC_DIR + path.sep) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          sendFile(res, resolved);
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'Endpoint no encontrado' });
        return;
      }

      sendJson(res, 404, { error: 'Página no encontrada' });
    } catch (error) {
      const statusCode = error.statusCode || 500;
      const message =
        statusCode >= 500 ? 'Error interno del servidor' : error.message || 'Petición inválida';
      if (statusCode >= 500) {
        console.error('[server error]', error);
      }
      if (!res.headersSent) {
        sendJson(res, statusCode, { error: message });
      }
    }
  });

  return {
    server,
    storage,
    auth,
    close() {
      return new Promise((resolve) => {
        server.close(() => {
          storage.close();
          resolve();
        });
      });
    },
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  loadDotEnv(path.join(ROOT_DIR, '.env'));

  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';

  const app = await createApp();

  app.server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `El puerto ${port} ya está en uso. Detén el otro proceso o arranca con otro puerto (ej. PORT=3001 npm start).`
      );
      process.exit(1);
    }
    throw err;
  });

  app.server.listen(port, host, () => {
    console.log(`Calendario de eventos activo en http://${host}:${port} (storage: ${app.storage.kind})`);
    if (app.auth.usingDefaultPassword) {
      console.warn(
        '[AVISO] ADMIN_PASSWORD no está definida. Usando contraseña temporal "admin123". Defínela antes de publicar.'
      );
    }
  });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
