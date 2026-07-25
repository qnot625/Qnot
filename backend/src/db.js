import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

/**
 * Deliberately dependency-free JSON store. Reads once into memory, writes the
 * whole file atomically on mutation. Fine for an admin console at this scale;
 * swap this module for a real driver when the rest of Q-NOT gets a database.
 */

const EMPTY = {
  organizations: [],
  branches: [],
  services: [],
  users: [],
  invites: [],
  roleRequests: [],
  permissionOverrides: {},
  appointments: [],
  queueTickets: [],
  events: [],
  guests: [],
  notificationTemplates: [],
  broadcasts: [],
  deliveries: [],
  invoices: [],
  auditLog: [],
  qguideUsage: [],
  qguideGuardrails: [],
  sessions: [],
};

let cache = null;
let writeChain = Promise.resolve();

function ensureDir(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}

export function load() {
  if (cache) return cache;
  ensureDir(config.dataFile);
  if (fs.existsSync(config.dataFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(config.dataFile, 'utf8'));
      cache = { ...structuredClone(EMPTY), ...parsed };
    } catch (err) {
      throw new Error(
        `Data file at ${config.dataFile} is not valid JSON (${err.message}). ` +
        'Delete it and run "npm run seed" to rebuild.',
      );
    }
  } else {
    cache = structuredClone(EMPTY);
  }
  return cache;
}

export function db() {
  return load();
}

/** Serialised so two concurrent requests cannot interleave a full-file write. */
export function persist() {
  const snapshot = JSON.stringify(load(), null, 2);
  writeChain = writeChain.then(async () => {
    ensureDir(config.dataFile);
    const tmp = `${config.dataFile}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, snapshot, 'utf8');
    await fs.promises.rename(tmp, config.dataFile);
  }).catch((err) => {
    console.error('[db] write failed:', err.message);
  });
  return writeChain;
}

export function replaceAll(next) {
  cache = { ...structuredClone(EMPTY), ...next };
  return persist();
}

export function resetCache() {
  cache = null;
}

export function id(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function nowIso() {
  return new Date().toISOString();
}

/** Shallow filter helper used by nearly every list endpoint. */
export function where(rows, predicate) {
  return rows.filter(predicate);
}

export function byId(rows, rowId) {
  return rows.find((r) => r.id === rowId) || null;
}

/**
 * Case-insensitive substring match across the given fields.
 * Powers the `search` query param on list endpoints.
 */
export function matchesSearch(row, term, fields) {
  if (!term) return true;
  const needle = String(term).toLowerCase();
  return fields.some((f) => String(row[f] ?? '').toLowerCase().includes(needle));
}

export function paginate(rows, { page = 1, pageSize = 25 } = {}) {
  const total = rows.length;
  const size = Math.max(1, Math.min(200, Number(pageSize) || 25));
  const current = Math.max(1, Number(page) || 1);
  const start = (current - 1) * size;
  return {
    rows: rows.slice(start, start + size),
    page: current,
    pageSize: size,
    total,
    totalPages: Math.max(1, Math.ceil(total / size)),
  };
}
