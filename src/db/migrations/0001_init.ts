import { CATEGORIES, CONFIDENCES, DISPOSITIONS, ITEM_STATUSES, PHOTO_SLOTS, sqlList } from '@/schemas/common';

/**
 * Initial schema. Runs inside a transaction (see migrate.ts), so per-connection pragmas
 * (foreign_keys, journal_mode) are set by the driver at open time, not here.
 *
 * Entry codes: entry_counter holds the highest number ever issued. It only goes up, so a
 * deleted item's code (already on a physical label) is never handed to another item.
 *
 * FTS: one items_fts row per item (rowid = items.id), rebuilt from scratch on every
 * UPDATE of items. Child tables (photos, spans) are not searched.
 */

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

const FTS_VALUES = (r: 'NEW') => `
  ${r}.id,
  ${r}.entry_code,
  ${r}.title,
  ${r}.category,
  COALESCE(${r}.description, ''),
  COALESCE(${r}.materials, '') || char(10) || COALESCE(${r}.era_or_style, '') || char(10) ||
    COALESCE(${r}.maker_marks, '') || char(10) || COALESCE(${r}.condition_notes, ''),
  COALESCE(${r}.location_room, '') || char(10) || COALESCE(${r}.location_spot, ''),
  COALESCE(${r}.provenance, '') || char(10) || COALESCE(${r}.assigned_to, ''),
  COALESCE((SELECT group_concat(value, char(10)) FROM json_each(${r}.ai_search_terms_json)), '')`;

const FTS_COLUMNS = 'rowid, entry_code, title, category, description, details, location, provenance, search_terms';

const nonNegative = (col: string) => `CHECK (${col} IS NULL OR ${col} >= 0)`;

export const migration0001 = `
CREATE TABLE entry_counter (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  last_number INTEGER NOT NULL CHECK (last_number >= 0)
);
INSERT INTO entry_counter (id, last_number) VALUES (1, 0);

CREATE TABLE items (
  id                    INTEGER PRIMARY KEY,
  uuid                  TEXT NOT NULL UNIQUE,
  entry_code            TEXT NOT NULL UNIQUE CHECK (entry_code GLOB 'P-[0-9][0-9][0-9]*'),
  title                 TEXT NOT NULL CHECK (length(trim(title)) > 0),
  category              TEXT NOT NULL CHECK (category IN ${sqlList(CATEGORIES)}),
  description           TEXT,
  materials             TEXT,
  era_or_style          TEXT,
  maker_marks           TEXT,
  condition_notes       TEXT,
  location_room         TEXT,
  location_spot         TEXT,
  provenance            TEXT,
  ai_value_low_cents    INTEGER ${nonNegative('ai_value_low_cents')},
  ai_value_high_cents   INTEGER ${nonNegative('ai_value_high_cents')},
  ai_search_terms_json  TEXT NOT NULL DEFAULT '[]'
                          CHECK (json_valid(ai_search_terms_json) AND json_type(ai_search_terms_json) = 'array'),
  ai_confidence         TEXT CHECK (ai_confidence IS NULL OR ai_confidence IN ${sqlList(CONFIDENCES)}),
  confirmed_value_cents INTEGER ${nonNegative('confirmed_value_cents')},
  valuation_date        TEXT CHECK (valuation_date IS NULL OR date(valuation_date) IS valuation_date),
  disposition           TEXT NOT NULL DEFAULT 'Undecided' CHECK (disposition IN ${sqlList(DISPOSITIONS)}),
  assigned_to           TEXT,
  status                TEXT NOT NULL DEFAULT 'needs_review' CHECK (status IN ${sqlList(ITEM_STATUSES)}),
  created_at            TEXT NOT NULL DEFAULT (${NOW}),
  updated_at            TEXT NOT NULL DEFAULT (${NOW}),
  CHECK ((ai_value_low_cents IS NULL) = (ai_value_high_cents IS NULL)),
  CHECK (ai_value_low_cents IS NULL OR ai_value_low_cents <= ai_value_high_cents),
  CHECK (CASE WHEN disposition = 'Assigned'
              THEN assigned_to IS NOT NULL AND length(trim(assigned_to)) > 0
              ELSE assigned_to IS NULL END),
  CHECK (location_spot IS NULL OR length(trim(COALESCE(location_room, ''))) > 0)
);

CREATE TABLE item_photos (
  id             INTEGER PRIMARY KEY,
  item_id        INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  position       INTEGER NOT NULL CHECK (position >= 0),
  slot           TEXT NOT NULL CHECK (slot IN ${sqlList(PHOTO_SLOTS)}),
  original_path  TEXT NOT NULL,
  processed_path TEXT NOT NULL,
  width          INTEGER NOT NULL CHECK (width > 0),
  height         INTEGER NOT NULL CHECK (height > 0),
  rotation       INTEGER NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 180, 270)),
  crop_json      TEXT CHECK (crop_json IS NULL OR json_valid(crop_json)),
  created_at     TEXT NOT NULL DEFAULT (${NOW}),
  UNIQUE (item_id, position)
);

CREATE TABLE uncertain_spans (
  id        INTEGER PRIMARY KEY,
  item_id   INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL CHECK (position >= 0),
  field     TEXT NOT NULL,
  raw_guess TEXT NOT NULL,
  reason    TEXT NOT NULL,
  resolved  INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1)),
  UNIQUE (item_id, position)
);

CREATE TABLE extraction_runs (
  id                     INTEGER PRIMARY KEY,
  item_id                INTEGER REFERENCES items(id) ON DELETE SET NULL,
  provider_kind          TEXT NOT NULL,
  model                  TEXT NOT NULL,
  started_at             TEXT NOT NULL,
  duration_ms            INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  outcome                TEXT NOT NULL CHECK (outcome IN ('success', 'error')),
  error_kind             TEXT,
  raw_response           TEXT,
  validation_issues_json TEXT,
  CHECK ((outcome = 'success') = (error_kind IS NULL))
);

CREATE TABLE app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX idx_items_updated     ON items(updated_at DESC);
CREATE INDEX idx_items_room        ON items(location_room COLLATE NOCASE);
CREATE INDEX idx_items_category    ON items(category);
CREATE INDEX idx_items_disposition ON items(disposition);
CREATE INDEX idx_photos_item       ON item_photos(item_id);
CREATE INDEX idx_spans_item        ON uncertain_spans(item_id);
CREATE INDEX idx_runs_item         ON extraction_runs(item_id);

CREATE VIRTUAL TABLE items_fts USING fts5(
  entry_code, title, category, description, details, location, provenance, search_terms,
  tokenize = 'porter unicode61 remove_diacritics 2',
  prefix   = '2 3'
);

CREATE TRIGGER items_fts_ai AFTER INSERT ON items BEGIN
  INSERT INTO items_fts(${FTS_COLUMNS}) VALUES (${FTS_VALUES('NEW')});
END;

CREATE TRIGGER items_fts_au AFTER UPDATE ON items BEGIN
  DELETE FROM items_fts WHERE rowid = OLD.id;
  INSERT INTO items_fts(${FTS_COLUMNS}) VALUES (${FTS_VALUES('NEW')});
END;

CREATE TRIGGER items_fts_ad AFTER DELETE ON items BEGIN
  DELETE FROM items_fts WHERE rowid = OLD.id;
END;
`;
