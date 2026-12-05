import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/server.js';

describe('Multi-Event Calendar Poll API', () => {
  let app;
  let baseUrl;
  let tmpDir;
  let adminCookie = '';
  let defaultEventId = '';
  let secondEventId = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calendar-test-'));
    app = await createApp({
      dataDir: tmpDir,
      adminPassword: 'secret-pin-42',
      cookieSecure: false,
    });

    await new Promise((resolve) => {
      app.server.listen(0, '127.0.0.1', resolve);
    });
    const addr = app.server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves healthcheck, home dashboard, event page, and admin HTML routes', async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.storage, 'sqlite');

    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Eventos activos/);

    const listRes = await fetch(`${baseUrl}/api/events`);
    assert.equal(listRes.status, 200);
    const { events } = await listRes.json();
    assert.equal(events.length, 1);
    defaultEventId = events[0].event.id;

    const eventPage = await fetch(`${baseUrl}/evento/${defaultEventId}`);
    assert.equal(eventPage.status, 200);
    assert.match(await eventPage.text(), /¿Quién eres\?/);

    const admin = await fetch(`${baseUrl}/admin`);
    assert.equal(admin.status, 200);
    assert.match(await admin.text(), /Acceso a \/admin/);
  });

  it('blocks unauthorized admin mutations and authenticates with valid password', async () => {
    const unauth = await fetch(`${baseUrl}/api/admin/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Hack',
        startDate: '2026-12-10',
        endDate: '2026-12-20',
      }),
    });
    assert.equal(unauth.status, 401);

    const badLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    const okLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'secret-pin-42' }),
    });
    assert.equal(okLogin.status, 200);
    const setCookie = okLogin.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('cal_admin_session='));
    adminCookie = setCookie.split(';')[0];
  });

  it('allows admin to create multiple events and archive one from home dashboard', async () => {
    const updateFirst = await fetch(`${baseUrl}/api/admin/events/${defaultEventId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: 'Comida',
        description: 'Comida en la noche',
        startDate: '2026-12-10',
        endDate: '2026-12-20',
        votingOpen: true,
        active: true,
        finalDate: null,
      }),
    });
    assert.equal(updateFirst.status, 200);

    const createSecond = await fetch(`${baseUrl}/api/admin/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: 'Posada',
        description: 'Posada de diciembre',
        startDate: '2026-12-15',
        endDate: '2026-12-24',
        votingOpen: true,
        active: true,
      }),
    });
    assert.equal(createSecond.status, 201);
    const created = await createSecond.json();
    secondEventId = created.event.id;
    assert.notEqual(secondEventId, defaultEventId);

    const createArchived = await fetch(`${baseUrl}/api/admin/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: 'Evento archivado',
        startDate: '2026-12-01',
        endDate: '2026-12-05',
        active: false,
      }),
    });
    assert.equal(createArchived.status, 201);

    // Public dashboard only shows active events
    const publicList = await (await fetch(`${baseUrl}/api/events`)).json();
    assert.equal(publicList.events.length, 2);

    // Admin sees all 3 events
    const adminList = await (
      await fetch(`${baseUrl}/api/admin/events`, { headers: { Cookie: adminCookie } })
    ).json();
    assert.equal(adminList.events.length, 3);
  });

  it('keeps votes isolated per event UUID and computes top voted days', async () => {
    const outOfRange = await fetch(`${baseUrl}/api/events/${defaultEventId}/votes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ana', dates: ['2026-12-25'] }),
    });
    assert.equal(outOfRange.status, 400);

    await fetch(`${baseUrl}/api/events/${defaultEventId}/votes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ana', dates: ['2026-12-12', '2026-12-18'] }),
    });
    await fetch(`${baseUrl}/api/events/${defaultEventId}/votes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Luis', dates: ['2026-12-18'] }),
    });

    // Same name voting on second event should stay completely separate
    await fetch(`${baseUrl}/api/events/${secondEventId}/votes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Ana', dates: ['2026-12-22'] }),
    });

    const first = await (await fetch(`${baseUrl}/api/events/${defaultEventId}`)).json();
    const second = await (await fetch(`${baseUrl}/api/events/${secondEventId}`)).json();

    assert.equal(first.stats.maxVotes, 2);
    assert.deepEqual(first.stats.topDates, ['2026-12-18']);
    assert.equal(first.participants.length, 2);

    assert.equal(second.stats.maxVotes, 1);
    assert.deepEqual(second.stats.topDates, ['2026-12-22']);
    assert.equal(second.participants.length, 1);
  });

  it('allows admin to delete participant, reset votes, and delete an event', async () => {
    const first = await (await fetch(`${baseUrl}/api/events/${defaultEventId}`)).json();
    const luis = first.participants.find((p) => p.name === 'Luis');
    assert.ok(luis);

    const delParticipant = await fetch(
      `${baseUrl}/api/admin/events/${defaultEventId}/participants/${luis.id}`,
      { method: 'DELETE', headers: { Cookie: adminCookie } }
    );
    assert.equal(delParticipant.status, 200);
    const afterDel = await delParticipant.json();
    assert.equal(afterDel.participants.length, 1);

    const resetRes = await fetch(`${baseUrl}/api/admin/events/${defaultEventId}/reset-votes`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    });
    assert.equal(resetRes.status, 200);
    assert.equal((await resetRes.json()).participants.length, 0);

    const delEvent = await fetch(`${baseUrl}/api/admin/events/${secondEventId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delEvent.status, 200);

    const missing = await fetch(`${baseUrl}/api/events/${secondEventId}`);
    assert.equal(missing.status, 404);
  });

  it('migrates legacy single-event SQLite databases without losing data', async () => {
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calendar-legacy-'));
    try {
      const dbPath = path.join(legacyDir, 'calendar.db');
      const legacyDb = new DatabaseSync(dbPath);
      legacyDb.exec(`
        CREATE TABLE event_config (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          voting_open INTEGER NOT NULL DEFAULT 1,
          final_date TEXT,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE participants (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          name_key TEXT NOT NULL UNIQUE,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE votes (
          participant_id INTEGER NOT NULL,
          vote_date TEXT NOT NULL,
          PRIMARY KEY (participant_id, vote_date)
        );
        INSERT INTO event_config VALUES (1, 'Comida', 'Comida en la noche', '2026-12-05', '2026-12-30', 1, NULL, '2026-12-05T00:00:00Z');
        INSERT INTO participants VALUES (1, 'Fer', 'fer', '2026-12-05T00:00:00Z');
        INSERT INTO votes VALUES (1, '2026-12-12');
      `);
      legacyDb.close();

      const migratedApp = await createApp({ dataDir: legacyDir, adminPassword: 'abc' });
      try {
        const events = migratedApp.storage.listEvents({ activeOnly: true });
        assert.equal(events.length, 1);
        assert.equal(events[0].event.title, 'Comida');
        assert.equal(events[0].participants.length, 1);
        assert.equal(events[0].participants[0].name, 'Fer');
        assert.deepEqual(events[0].participants[0].dates, ['2026-12-12']);
      } finally {
        await migratedApp.close();
      }
    } finally {
      fs.rmSync(legacyDir, { recursive: true, force: true });
    }
  });
});
