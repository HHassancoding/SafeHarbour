import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  APPROVER_ACTOR, EMPTY_FIELDS, FIELD_ACTOR, INCIDENT_ID, POLICY, PROGRAMME_ID, PROGRAMME_WALLET,
  RECIPIENT_ACTOR, extractFields,
} from './domain.mjs';

const schema = `
  CREATE TABLE IF NOT EXISTS actors (
    id TEXT PRIMARY KEY, display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('field', 'approver', 'recipient'))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, location_label TEXT NOT NULL,
    description TEXT NOT NULL, source_type TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS wallets (
    id TEXT PRIMARY KEY, owner_type TEXT NOT NULL CHECK(owner_type IN ('programme', 'household')),
    owner_id TEXT NOT NULL, currency TEXT NOT NULL CHECK(currency = 'GBP'),
    balance_pence INTEGER NOT NULL CHECK(balance_pence >= 0),
    UNIQUE (owner_type, owner_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS programmes (
    id TEXT PRIMARY KEY, incident_id TEXT NOT NULL REFERENCES incidents(id), name TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0, 1)), policy_version TEXT NOT NULL,
    initial_funding_pence INTEGER NOT NULL CHECK(initial_funding_pence >= 0),
    wallet_id TEXT NOT NULL UNIQUE REFERENCES wallets(id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS households (
    id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, address_key TEXT NOT NULL,
    recipient_actor_id TEXT UNIQUE REFERENCES actors(id), wallet_id TEXT NOT NULL UNIQUE REFERENCES wallets(id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS household_addresses ON households(address_key);
  CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY, programme_id TEXT NOT NULL REFERENCES programmes(id),
    household_id TEXT NOT NULL REFERENCES households(id),
    assessment_status TEXT NOT NULL CHECK(assessment_status IN ('DRAFT','EXTRACTED','VERIFIED','NEEDS_CLARIFICATION')),
    assessment_version INTEGER NOT NULL CHECK(assessment_version >= 1),
    clarification_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    UNIQUE (programme_id, household_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS assessments (
    case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, version INTEGER NOT NULL,
    source_notes TEXT NOT NULL, extracted_fields TEXT, extraction_mode TEXT CHECK(extraction_mode IN ('offline', 'sample')),
    reviewed_fields TEXT NOT NULL, verified_by TEXT REFERENCES actors(id), verified_at TEXT,
    CHECK ((verified_by IS NULL) = (verified_at IS NULL)),
    CHECK ((extracted_fields IS NULL) = (extraction_mode IS NULL)),
    PRIMARY KEY (case_id, version)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS review_flags (
    id INTEGER PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    matched_case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    matched_field TEXT NOT NULL, matched_value TEXT NOT NULL, reason TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('OPEN', 'RESOLVED')),
    decision TEXT CHECK(decision IN ('DISTINCT_HOUSEHOLDS','LINKED_DUPLICATE','MORE_INFORMATION')),
    decision_note TEXT, decided_by TEXT REFERENCES actors(id), decided_at TEXT,
    CHECK (case_id != matched_case_id), CHECK ((decision IS NULL) = (decision_note IS NULL)),
    CHECK (status = 'OPEN' OR decision IN ('DISTINCT_HOUSEHOLDS', 'LINKED_DUPLICATE')),
    UNIQUE (case_id, matched_case_id, matched_field)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS awards (
    id TEXT PRIMARY KEY, case_id TEXT NOT NULL UNIQUE REFERENCES cases(id) ON DELETE CASCADE,
    amount_pence INTEGER NOT NULL CHECK(amount_pence > 0), breakdown TEXT NOT NULL,
    policy_version TEXT NOT NULL, assessment_version INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('PROPOSED','ON_HOLD','APPROVED','INVALIDATED','PAID')),
    approved_by TEXT REFERENCES actors(id), approved_at TEXT, approval_snapshot TEXT,
    FOREIGN KEY (case_id, assessment_version) REFERENCES assessments(case_id, version)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY, award_id TEXT NOT NULL UNIQUE REFERENCES awards(id) ON DELETE CASCADE,
    amount_pence INTEGER NOT NULL CHECK(amount_pence > 0),
    source_wallet_id TEXT NOT NULL REFERENCES wallets(id), destination_wallet_id TEXT NOT NULL REFERENCES wallets(id),
    issued_at TEXT NOT NULL, CHECK (source_wallet_id != destination_wallet_id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ledger_entries (
    payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    wallet_id TEXT NOT NULL REFERENCES wallets(id), direction TEXT NOT NULL CHECK(direction IN ('DEBIT','CREDIT')),
    amount_pence INTEGER NOT NULL CHECK(amount_pence > 0), PRIMARY KEY (payment_id, direction)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS receipts (
    payment_id TEXT PRIMARY KEY REFERENCES payments(id) ON DELETE CASCADE,
    recipient_actor_id TEXT REFERENCES actors(id),
    status TEXT NOT NULL CHECK(status IN ('AWAITING_CONFIRMATION','CONFIRMED')),
    recorded_at TEXT, CHECK ((status = 'CONFIRMED') = (recorded_at IS NOT NULL))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS audit_events (
    id INTEGER PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL REFERENCES actors(id), event_type TEXT NOT NULL,
    details TEXT NOT NULL, created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS audit_by_case ON audit_events(case_id, id DESC);
`;

export function transact(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function audit(db, caseId, actorId, type, details, time = new Date().toISOString()) {
  db.prepare('INSERT INTO audit_events (case_id, actor_id, event_type, details, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(caseId, actorId, type, JSON.stringify(details), time);
}

export function openDatabase(path = process.env.RELIEFFLOW_DB ?? '.reliefflow/demo.sqlite') {
  if (path !== ':memory:') {
    path = resolve(path);
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
  db.exec(schema);
  transact(db, () => {
    if (!db.prepare('SELECT id FROM programmes WHERE id = ?').get(PROGRAMME_ID)) seed(db);
  });
  return db;
}

export function resetDatabase(db) {
  return transact(db, () => {
    db.exec('DELETE FROM cases; DELETE FROM programmes; DELETE FROM households; DELETE FROM wallets; DELETE FROM incidents; DELETE FROM actors;');
    seed(db);
  });
}

export function insertHousehold(db, reference, addressKey, recipientId = null) {
  const walletId = `wallet-${reference.toLowerCase()}`;
  db.prepare('INSERT INTO wallets VALUES (?, ?, ?, ?, ?)').run(walletId, 'household', reference, 'GBP', 0);
  db.prepare('INSERT INTO households VALUES (?, ?, ?, ?, ?)').run(reference, reference, addressKey, recipientId, walletId);
}

export function flagOverlaps(db, caseId, actorId, time) {
  const matches = db.prepare(`
    SELECT other.id AS id, current_household.address_key AS address
    FROM cases AS current_case JOIN households AS current_household ON current_household.id = current_case.household_id
    JOIN households AS other_household ON other_household.address_key = current_household.address_key
    JOIN cases AS other ON other.household_id = other_household.id AND other.programme_id = current_case.programme_id
    WHERE current_case.id = ? AND other.id != current_case.id
    ORDER BY other.id
  `).all(caseId);
  for (const match of matches) {
    const reason = 'Different household references share this synthetic address reference.';
    db.prepare('INSERT INTO review_flags (case_id, matched_case_id, matched_field, matched_value, reason, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(caseId, match.id, 'Synthetic address reference', match.address, reason, 'OPEN');
    audit(db, caseId, actorId, 'REVIEW_HOLD_ADDED', { matchedCaseReference: match.id, matchedAddress: match.address, reason }, time);
  }
}

function seed(db) {
  const createdAt = '2026-11-25T09:00:00.000Z';
  const actor = db.prepare('INSERT INTO actors VALUES (?, ?, ?)');
  actor.run(FIELD_ACTOR, 'Field Staff 01', 'field');
  actor.run(APPROVER_ACTOR, 'Approver 01', 'approver');
  actor.run(RECIPIENT_ACTOR, 'Recipient H-104', 'recipient');
  db.prepare('INSERT INTO incidents VALUES (?, ?, ?, ?, ?)').run(
    INCIDENT_ID, 'Alderbrook river flooding', 'Alderbrook floodplain',
    'Prolonged rainfall led to river flooding across homes in the Alderbrook floodplain.', 'Synthetic incident',
  );
  db.prepare('INSERT INTO wallets VALUES (?, ?, ?, ?, ?)').run(PROGRAMME_WALLET, 'programme', PROGRAMME_ID, 'GBP', 1_000_000);
  db.prepare('INSERT INTO programmes VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    PROGRAMME_ID, INCIDENT_ID, 'Emergency Household Support', 1, POLICY.version, 1_000_000, PROGRAMME_WALLET,
  );
  const seededCases = [
    { number: '104', address: 'SYN-RIVER-014', status: 'DRAFT', notes: '', clarification: null, recipient: RECIPIENT_ACTOR },
    {
      number: '105', address: 'SYN-RIVER-014', status: 'VERIFIED',
      notes: 'Two adults and one dependent child. Floodwater entered the home. No displacement. Property connection was verified.',
      clarification: null, recipient: null,
    },
    {
      number: '106', address: 'SYN-MEADOW-026', status: 'NEEDS_CLARIFICATION',
      notes: 'One adult and zero dependent children. Flood impact is unconfirmed. They remained in their home. Property connection was verified.',
      clarification: 'Confirm whether floodwater affected this household before verification.', recipient: null,
    },
  ];

  for (const record of seededCases) {
    const household = `H-${record.number}`;
    const caseId = `RF-${record.number}`;
    insertHousehold(db, household, record.address, record.recipient);
    db.prepare('INSERT INTO cases VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(caseId, PROGRAMME_ID, household, record.status, 1, record.clarification, createdAt, createdAt);
    const extracted = record.notes ? extractFields(record.notes) : null;
    const fields = extracted ? Object.fromEntries(Object.entries(extracted).map(([key, value]) => [key, value.value])) : EMPTY_FIELDS;
    const verified = record.status === 'VERIFIED';
    db.prepare('INSERT INTO assessments VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      caseId, 1, record.notes, extracted ? JSON.stringify(extracted) : null, extracted ? 'offline' : null,
      JSON.stringify(fields), verified ? FIELD_ACTOR : null, verified ? createdAt : null,
    );
    audit(db, caseId, FIELD_ACTOR, 'CASE_CREATED', { householdReference: household, startingCase: true }, createdAt);
    if (extracted) audit(db, caseId, FIELD_ACTOR, 'FIELDS_EXTRACTED', { mode: 'offline', assessmentVersion: 1 }, createdAt);
    if (verified) audit(db, caseId, FIELD_ACTOR, 'ASSESSMENT_VERIFIED', { assessmentVersion: 1 }, createdAt);
    if (record.clarification) audit(db, caseId, APPROVER_ACTOR, 'CLARIFICATION_REQUESTED', { note: record.clarification }, createdAt);
    flagOverlaps(db, caseId, FIELD_ACTOR, createdAt);
  }
}
