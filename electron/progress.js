'use strict';
/**
 * Local watch progress: userData/progress.json
 * { version: 1, items: { [key]: { t, d, at } } }  (t/d in seconds, at = ms timestamp)
 * TTL: 30 days. Expired entries are pruned on load/get/set/remove.
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 400;

let file = null;
let items = {};
let loaded = false;

function prune() {
  const cutoff = Date.now() - TTL;
  let changed = false;
  for (const k of Object.keys(items)) {
    const v = items[k];
    if (!v || !Number.isFinite(v.at) || v.at < cutoff || !Number.isFinite(v.t) || v.t < 0) {
      delete items[k];
      changed = true;
    }
  }
  const keys = Object.keys(items);
  if (keys.length > MAX_ITEMS) {
    keys.sort((a, b) => items[b].at - items[a].at);
    for (const k of keys.slice(MAX_ITEMS)) {
      delete items[k];
      changed = true;
    }
  }
  return changed;
}

function persist() {
  if (!file) return;
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, items }), 'utf8');
    fs.renameSync(tmp, file);
  } catch (e) {
    console.error('[progress] save failed:', e.message);
  }
}

function load() {
  if (loaded) return;
  file = path.join(app.getPath('userData'), 'progress.json');
  loaded = true;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    items = (raw && raw.items && typeof raw.items === 'object' && !Array.isArray(raw.items)) ? raw.items : {};
  } catch {
    items = {};
  }
  if (prune()) persist();
}

function init() {
  load();
}

function getAll() {
  load();
  if (prune()) persist();
  return { ...items };
}

function get(key) {
  load();
  if (prune()) persist();
  const k = String(key || '').trim();
  return (k && items[k]) || null;
}

/**
 * Save position for key. t < 3s -> ignored (keeps any previous entry).
 * Finished (remaining <= 3s or >= 98%) -> entry removed so next open starts from 0.
 */
function set(key, t, d) {
  load();
  const k = String(key || '').trim();
  if (!k) return;
  const tt = Number(t);
  const dd = Number(d);
  if (!Number.isFinite(tt) || tt < 3) return;
  if (dd > 0 && (dd - tt <= 3 || tt / dd >= 0.98)) {
    if (items[k]) {
      delete items[k];
      persist();
    }
    return;
  }
  const prev = items[k];
  const nextT = Math.round(tt * 10) / 10;
  const nextD = Number.isFinite(dd) && dd > 0 ? Math.round(dd * 10) / 10 : 0;
  if (prev && Math.abs(prev.t - nextT) < 0.5 && prev.d === nextD) {
    prev.at = Date.now();
    return;
  }
  items[k] = { t: nextT, d: nextD, at: Date.now() };
  prune();
  persist();
}

function remove(key) {
  load();
  const k = String(key || '').trim();
  if (k && items[k]) {
    delete items[k];
    persist();
  }
}

module.exports = { init, getAll, get, set, remove, TTL };
