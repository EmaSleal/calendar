import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { addDaysIso, getTodayIso, isDateInRange } from './dates.js';

export function normalizeNameKey(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function cleanDisplayName(name) {
  return name.trim().replace(/\s+/g, ' ');
}

function createDefaultEvent() {
  const today = getTodayIso();
  const nowIso = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    title: 'Próximo evento',
    description:
      'Selecciona todos los días en los que tienes disponibilidad para elegir la mejor fecha entre todos.',
    startDate: today,
    endDate: addDaysIso(today, 21),
    votingOpen: true,
    active: true,
    finalDate: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function buildEventSummary(event, participants) {
  const votesByDate = new Map();
  let outOfRangeCount = 0;

  const formattedParticipants = participants
    .map((p) => {
      const inRangeDates = [];
      for (const date of p.dates) {
        if (isDateInRange(date, event.startDate, event.endDate)) {
          inRangeDates.push(date);
          let voters = votesByDate.get(date);
          if (!voters) {
            voters = [];
            votesByDate.set(date, voters);
          }
          voters.push(p.name);
        } else {
          outOfRangeCount += 1;
        }
      }
      inRangeDates.sort();
      return {
        id: p.id,
        name: p.name,
        dates: inRangeDates,
        totalStoredDates: p.dates.length,
        updatedAt: p.updatedAt,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));

  const ranking = Array.from(votesByDate.entries())
    .map(([date, voters]) => ({
      date,
      count: voters.length,
      voters: [...voters].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })),
    }))
    .sort((a, b) => b.count - a.count || a.date.localeCompare(b.date));

  const maxVotes = ranking.length > 0 ? ranking[0].count : 0;
  const topDates = ranking.filter((entry) => entry.count === maxVotes).map((entry) => entry.date);

  return {
    event,
    participants: formattedParticipants,
    ranking,
    stats: {
      totalParticipants: formattedParticipants.length,
      activeParticipants: formattedParticipants.filter((p) => p.dates.length > 0).length,
      totalDaysVoted: ranking.length,
      maxVotes,
      topDates,
      outOfRangeCount,
    },
  };
}

function mapEventRow(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startDate: row.start_date,
    endDate: row.end_date,
    votingOpen: Boolean(row.voting_open),
    active: Boolean(row.active),
    finalDate: row.final_date || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

class SqliteStorage {
  constructor(DatabaseSync, dbPath) {
    this.kind = 'sqlite';
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  hasTable(name) {
    const row = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name);
    return Boolean(row);
  }

  hasColumn(table, column) {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all();
    return cols.some((c) => c.name === column);
  }

  initSchema() {
    const hasLegacyEventConfig = this.hasTable('event_config');
    const hasEventsTable = this.hasTable('events');

    if (hasLegacyEventConfig && !hasEventsTable) {
      this.migrateFromLegacySingleEvent();
      return;
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        voting_open INTEGER NOT NULL DEFAULT 1,
        active INTEGER NOT NULL DEFAULT 1,
        final_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS participants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id TEXT NOT NULL,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(event_id, name_key),
        FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS votes (
        participant_id INTEGER NOT NULL,
        vote_date TEXT NOT NULL,
        PRIMARY KEY (participant_id, vote_date),
        FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_participants_event ON participants(event_id);
      CREATE INDEX IF NOT EXISTS idx_votes_date ON votes(vote_date);
    `);

    const countRow = this.db.prepare('SELECT COUNT(*) AS count FROM events').get();
    if (countRow.count === 0) {
      const def = createDefaultEvent();
      this.db
        .prepare(
          `INSERT INTO events (id, title, description, start_date, end_date, voting_open, active, final_date, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          def.id,
          def.title,
          def.description,
          def.startDate,
          def.endDate,
          def.votingOpen ? 1 : 0,
          def.active ? 1 : 0,
          def.finalDate,
          def.createdAt,
          def.updatedAt
        );
    }
  }

  migrateFromLegacySingleEvent() {
    this.db.exec('PRAGMA foreign_keys = OFF;');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const legacyEvent = this.db.prepare('SELECT * FROM event_config WHERE id = 1').get();
      const legacyParticipants = this.hasTable('participants')
        ? this.db.prepare('SELECT id, name, name_key, updated_at FROM participants').all()
        : [];
      const legacyVotes = this.hasTable('votes')
        ? this.db.prepare('SELECT participant_id, vote_date FROM votes').all()
        : [];

      this.db.exec('DROP TABLE IF EXISTS votes;');
      this.db.exec('DROP TABLE IF EXISTS participants;');
      this.db.exec('DROP TABLE IF EXISTS event_config;');

      this.db.exec(`
        CREATE TABLE events (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          voting_open INTEGER NOT NULL DEFAULT 1,
          active INTEGER NOT NULL DEFAULT 1,
          final_date TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE participants (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id TEXT NOT NULL,
          name TEXT NOT NULL,
          name_key TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(event_id, name_key),
          FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
        );

        CREATE TABLE votes (
          participant_id INTEGER NOT NULL,
          vote_date TEXT NOT NULL,
          PRIMARY KEY (participant_id, vote_date),
          FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE CASCADE
        );

        CREATE INDEX idx_participants_event ON participants(event_id);
        CREATE INDEX idx_votes_date ON votes(vote_date);
      `);

      const eventId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const ev = legacyEvent || {
        title: 'Próximo evento',
        description: '',
        start_date: getTodayIso(),
        end_date: addDaysIso(getTodayIso(), 21),
        voting_open: 1,
        final_date: null,
        updated_at: nowIso,
      };

      this.db
        .prepare(
          `INSERT INTO events (id, title, description, start_date, end_date, voting_open, active, final_date, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .run(
          eventId,
          ev.title,
          ev.description || '',
          ev.start_date,
          ev.end_date,
          ev.voting_open ? 1 : 0,
          ev.final_date || null,
          ev.updated_at || nowIso,
          ev.updated_at || nowIso
        );

      const insertParticipant = this.db.prepare(
        'INSERT INTO participants (id, event_id, name, name_key, updated_at) VALUES (?, ?, ?, ?, ?)'
      );
      for (const p of legacyParticipants) {
        insertParticipant.run(p.id, eventId, p.name, p.name_key, p.updated_at || nowIso);
      }

      const insertVote = this.db.prepare(
        'INSERT INTO votes (participant_id, vote_date) VALUES (?, ?)'
      );
      for (const v of legacyVotes) {
        insertVote.run(v.participant_id, v.vote_date);
      }

      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  getEventRow(eventId) {
    const row = this.db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
    return row ? mapEventRow(row) : null;
  }

  getEventState(eventId) {
    const event = this.getEventRow(eventId);
    if (!event) return null;

    const participantRows = this.db
      .prepare('SELECT id, name, updated_at FROM participants WHERE event_id = ? ORDER BY id ASC')
      .all(eventId);

    const voteRows = this.db
      .prepare(
        `SELECT v.participant_id, v.vote_date
         FROM votes v
         JOIN participants p ON p.id = v.participant_id
         WHERE p.event_id = ?
         ORDER BY v.vote_date ASC`
      )
      .all(eventId);

    const votesMap = new Map();
    for (const row of voteRows) {
      let arr = votesMap.get(row.participant_id);
      if (!arr) {
        arr = [];
        votesMap.set(row.participant_id, arr);
      }
      arr.push(row.vote_date);
    }

    const participants = participantRows.map((p) => ({
      id: p.id,
      name: p.name,
      dates: votesMap.get(p.id) || [],
      updatedAt: p.updated_at,
    }));

    return buildEventSummary(event, participants);
  }

  listEvents({ activeOnly = false } = {}) {
    const query = activeOnly
      ? 'SELECT * FROM events WHERE active = 1 ORDER BY created_at DESC'
      : 'SELECT * FROM events ORDER BY active DESC, created_at DESC';
    const rows = this.db.prepare(query).all();
    return rows.map((row) => this.getEventState(row.id));
  }

  createEvent({ title, description, startDate, endDate, votingOpen = true, active = true, finalDate = null }) {
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO events (id, title, description, start_date, end_date, voting_open, active, final_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        title,
        description,
        startDate,
        endDate,
        votingOpen ? 1 : 0,
        active ? 1 : 0,
        finalDate || null,
        nowIso,
        nowIso
      );
    return this.getEventState(id);
  }

  updateEvent(eventId, { title, description, startDate, endDate, votingOpen, active, finalDate }) {
    const existing = this.getEventRow(eventId);
    if (!existing) return null;

    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE events
         SET title = ?, description = ?, start_date = ?, end_date = ?, voting_open = ?, active = ?, final_date = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        title,
        description,
        startDate,
        endDate,
        votingOpen ? 1 : 0,
        active ? 1 : 0,
        finalDate || null,
        nowIso,
        eventId
      );
    return this.getEventState(eventId);
  }

  deleteEvent(eventId) {
    const result = this.db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    return result.changes > 0;
  }

  saveParticipantVotes(eventId, rawName, uniqueDates) {
    const displayName = cleanDisplayName(rawName);
    const nameKey = normalizeNameKey(rawName);
    const nowIso = new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.db
        .prepare('SELECT id FROM participants WHERE event_id = ? AND name_key = ?')
        .get(eventId, nameKey);

      if (uniqueDates.length === 0) {
        if (existing) {
          this.db.prepare('DELETE FROM participants WHERE id = ?').run(existing.id);
        }
        this.db.exec('COMMIT');
        return { participant: null, state: this.getEventState(eventId) };
      }

      let participantId;
      if (existing) {
        participantId = existing.id;
        this.db
          .prepare('UPDATE participants SET name = ?, updated_at = ? WHERE id = ?')
          .run(displayName, nowIso, participantId);
        this.db.prepare('DELETE FROM votes WHERE participant_id = ?').run(participantId);
      } else {
        const result = this.db
          .prepare(
            'INSERT INTO participants (event_id, name, name_key, updated_at) VALUES (?, ?, ?, ?)'
          )
          .run(eventId, displayName, nameKey, nowIso);
        participantId = Number(result.lastInsertRowid);
      }

      const insertVote = this.db.prepare(
        'INSERT INTO votes (participant_id, vote_date) VALUES (?, ?)'
      );
      for (const date of uniqueDates) {
        insertVote.run(participantId, date);
      }

      this.db.exec('COMMIT');
      return {
        participant: { id: participantId, name: displayName, dates: uniqueDates, updatedAt: nowIso },
        state: this.getEventState(eventId),
      };
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  deleteParticipant(eventId, participantId) {
    const result = this.db
      .prepare('DELETE FROM participants WHERE id = ? AND event_id = ?')
      .run(participantId, eventId);
    return { deleted: result.changes > 0, state: this.getEventState(eventId) };
  }

  resetVotes(eventId) {
    this.db.prepare('DELETE FROM participants WHERE event_id = ?').run(eventId);
    return this.getEventState(eventId);
  }

  close() {
    this.db.close();
  }
}

class JsonFileStorage {
  constructor(filePath) {
    this.kind = 'json';
    this.filePath = filePath;
    this.data = this.load();
  }

  load() {
    if (fs.existsSync(this.filePath)) {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (raw.event && !Array.isArray(raw.events)) {
        const eventId = crypto.randomUUID();
        const migrated = {
          nextParticipantId: raw.nextParticipantId || 1,
          events: [
            {
              id: eventId,
              ...raw.event,
              active: true,
              createdAt: raw.event.updatedAt || new Date().toISOString(),
            },
          ],
          participants: (raw.participants || []).map((p) => ({ ...p, eventId })),
        };
        this.persist(migrated);
        return migrated;
      }
      return raw;
    }
    const initial = {
      nextParticipantId: 1,
      events: [createDefaultEvent()],
      participants: [],
    };
    this.persist(initial);
    return initial;
  }

  persist(payload = this.data) {
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }

  getEventRow(eventId) {
    const ev = this.data.events.find((e) => e.id === eventId);
    return ev ? { ...ev } : null;
  }

  getEventState(eventId) {
    const event = this.getEventRow(eventId);
    if (!event) return null;
    const participants = this.data.participants
      .filter((p) => p.eventId === eventId)
      .map((p) => ({ ...p, dates: [...p.dates] }));
    return buildEventSummary(event, participants);
  }

  listEvents({ activeOnly = false } = {}) {
    return this.data.events
      .filter((e) => (activeOnly ? e.active : true))
      .sort((a, b) => Number(b.active) - Number(a.active) || b.createdAt.localeCompare(a.createdAt))
      .map((e) => this.getEventState(e.id));
  }

  createEvent({ title, description, startDate, endDate, votingOpen = true, active = true, finalDate = null }) {
    const nowIso = new Date().toISOString();
    const ev = {
      id: crypto.randomUUID(),
      title,
      description,
      startDate,
      endDate,
      votingOpen: Boolean(votingOpen),
      active: Boolean(active),
      finalDate: finalDate || null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.data.events.push(ev);
    this.persist();
    return this.getEventState(ev.id);
  }

  updateEvent(eventId, { title, description, startDate, endDate, votingOpen, active, finalDate }) {
    const idx = this.data.events.findIndex((e) => e.id === eventId);
    if (idx === -1) return null;
    this.data.events[idx] = {
      ...this.data.events[idx],
      title,
      description,
      startDate,
      endDate,
      votingOpen: Boolean(votingOpen),
      active: Boolean(active),
      finalDate: finalDate || null,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.getEventState(eventId);
  }

  deleteEvent(eventId) {
    const before = this.data.events.length;
    this.data.events = this.data.events.filter((e) => e.id !== eventId);
    if (this.data.events.length === before) return false;
    this.data.participants = this.data.participants.filter((p) => p.eventId !== eventId);
    this.persist();
    return true;
  }

  saveParticipantVotes(eventId, rawName, uniqueDates) {
    const displayName = cleanDisplayName(rawName);
    const nameKey = normalizeNameKey(rawName);
    const nowIso = new Date().toISOString();

    const idx = this.data.participants.findIndex(
      (p) => p.eventId === eventId && p.nameKey === nameKey
    );
    if (uniqueDates.length === 0) {
      if (idx !== -1) {
        this.data.participants.splice(idx, 1);
        this.persist();
      }
      return { participant: null, state: this.getEventState(eventId) };
    }

    let participant;
    if (idx !== -1) {
      participant = {
        ...this.data.participants[idx],
        name: displayName,
        dates: [...uniqueDates],
        updatedAt: nowIso,
      };
      this.data.participants[idx] = participant;
    } else {
      participant = {
        id: this.data.nextParticipantId++,
        eventId,
        name: displayName,
        nameKey,
        dates: [...uniqueDates],
        updatedAt: nowIso,
      };
      this.data.participants.push(participant);
    }

    this.persist();
    return {
      participant: {
        id: participant.id,
        name: participant.name,
        dates: participant.dates,
        updatedAt: participant.updatedAt,
      },
      state: this.getEventState(eventId),
    };
  }

  deleteParticipant(eventId, participantId) {
    const before = this.data.participants.length;
    this.data.participants = this.data.participants.filter(
      (p) => !(p.eventId === eventId && p.id === participantId)
    );
    const deleted = this.data.participants.length !== before;
    if (deleted) {
      this.persist();
    }
    return { deleted, state: this.getEventState(eventId) };
  }

  resetVotes(eventId) {
    this.data.participants = this.data.participants.filter((p) => p.eventId !== eventId);
    this.persist();
    return this.getEventState(eventId);
  }

  close() {}
}

export async function createStorage(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = path.join(dataDir, 'calendar.db');
    return new SqliteStorage(DatabaseSync, dbPath);
  } catch {
    const jsonPath = path.join(dataDir, 'calendar.json');
    return new JsonFileStorage(jsonPath);
  }
}
