import { DatabaseSync } from 'node:sqlite'
import { DB_PATH, ensureDirs } from './utils/paths.js'

ensureDirs()

export const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

const MIGRATIONS = [
  {
    version: 1,
    up(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS batches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          location TEXT DEFAULT '',
          dialect_label TEXT DEFAULT '',
          milestone_interval INTEGER NOT NULL DEFAULT 30,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS speakers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          gender TEXT DEFAULT '',
          age_group TEXT DEFAULT '',
          accent_note TEXT DEFAULT '',
          batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS words (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          headword TEXT NOT NULL,
          category TEXT DEFAULT '通用',
          hint TEXT DEFAULT '',
          example_sentence TEXT DEFAULT '',
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS recordings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          client_id TEXT NOT NULL UNIQUE,
          batch_id INTEGER NOT NULL REFERENCES batches(id),
          speaker_id INTEGER NOT NULL REFERENCES speakers(id),
          word_id INTEGER NOT NULL REFERENCES words(id),
          status TEXT NOT NULL CHECK (status IN ('recorded', 'skipped')),
          take_no INTEGER NOT NULL DEFAULT 1,
          take_type TEXT NOT NULL DEFAULT 'primary' CHECK (take_type IN ('primary', 'rerecord', 'variant')),
          replaces_client_id TEXT,
          skip_reason TEXT DEFAULT '',
          note TEXT DEFAULT '',
          audio_rel_path TEXT DEFAULT '',
          mime_type TEXT DEFAULT '',
          file_size INTEGER NOT NULL DEFAULT 0,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          device_id TEXT DEFAULT '',
          soft_deleted INTEGER NOT NULL DEFAULT 0,
          deleted_reason TEXT DEFAULT '',
          deleted_at TEXT,
          recorded_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE INDEX IF NOT EXISTS idx_recordings_batch_speaker_word
          ON recordings(batch_id, speaker_id, word_id, soft_deleted);
        CREATE INDEX IF NOT EXISTS idx_recordings_status
          ON recordings(status, soft_deleted);

        CREATE TABLE IF NOT EXISTS interview_topics (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          stage_label TEXT DEFAULT '热身',
          prompts_json TEXT NOT NULL DEFAULT '[]',
          follow_ups_json TEXT NOT NULL DEFAULT '[]',
          tips TEXT DEFAULT '',
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );

        CREATE TABLE IF NOT EXISTS interview_notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
          speaker_id INTEGER REFERENCES speakers(id) ON DELETE SET NULL,
          topic_id INTEGER REFERENCES interview_topics(id) ON DELETE SET NULL,
          content TEXT NOT NULL,
          device_id TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
      `)
    }
  },
  {
    version: 2,
    up(database) {
      // 区分「词汇收录」与「例句收录」，历史记录默认归为词汇收录
      database.exec(`
        ALTER TABLE recordings ADD COLUMN item_type TEXT NOT NULL DEFAULT 'word';
        CREATE INDEX IF NOT EXISTS idx_recordings_item_type
          ON recordings(batch_id, speaker_id, word_id, item_type, soft_deleted);
      `)
      // 跳过原因文案统一：「年轻人不会说」→「不会说」
      database.exec(`UPDATE recordings SET skip_reason = '不会说' WHERE skip_reason = '年轻人不会说';`)
      // 术语统一：田野采集 → 方言语料采集
      database.exec(`
        UPDATE settings
        SET value = '方言 Swadesh 200 词方言语料采集'
        WHERE key = 'project_title' AND value = '方言 Swadesh 200 词田野采集';
        UPDATE batches SET name = REPLACE(name, '田野', '方言语料采集') WHERE name LIKE '%田野%';
      `      )
    }
  },
  {
    version: 3,
    up(database) {
      // 多词表：一个项目可拆分多个自定义词表（如把 200 词拆成 4 组，每组 50 词）
      database.exec(`
        CREATE TABLE IF NOT EXISTS word_lists (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT DEFAULT '',
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
      `)
      const info = database
        .prepare(
          `INSERT INTO word_lists (code, name, description, sort_order, is_active)
           VALUES ('DEFAULT', '默认词表', '系统初始词表', 0, 1)`
        )
        .run()
      const defaultListId = Number(info.lastInsertRowid)

      database.exec(`
        ALTER TABLE batches ADD COLUMN word_list_id INTEGER REFERENCES word_lists(id);
        ALTER TABLE speakers ADD COLUMN word_list_id INTEGER REFERENCES word_lists(id);
      `)
      database.prepare('UPDATE batches SET word_list_id = ? WHERE word_list_id IS NULL').run(defaultListId)

      // 重建 words 表：词目编号改为「词表内唯一」，原词目全部归入默认词表
      database.exec(`
        CREATE TABLE words_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          list_id INTEGER NOT NULL REFERENCES word_lists(id) ON DELETE CASCADE,
          code TEXT NOT NULL,
          headword TEXT NOT NULL,
          category TEXT DEFAULT '通用',
          hint TEXT DEFAULT '',
          example_sentence TEXT DEFAULT '',
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
          UNIQUE(list_id, code)
        );
      `)
      database
        .prepare(
          `INSERT INTO words_new (id, list_id, code, headword, category, hint, example_sentence, sort_order, is_active, created_at)
           SELECT id, ?, code, headword, category, hint, example_sentence, sort_order, is_active, created_at FROM words`
        )
        .run(defaultListId)
      database.exec(`
        DROP TABLE words;
        ALTER TABLE words_new RENAME TO words;
        CREATE INDEX IF NOT EXISTS idx_words_list
          ON words(list_id, sort_order);
      `)
    }
  },
  {
    version: 4,
    up(database) {
      // 采访题库极简为「纯问题录入」
      database.exec(`
        CREATE TABLE IF NOT EXISTS interview_questions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          content TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        ALTER TABLE interview_notes ADD COLUMN question_id INTEGER REFERENCES interview_questions(id) ON DELETE SET NULL;
      `)

      // 把旧题库里的核心问题迁移为纯问题列表
      const topics = database
        .prepare('SELECT title, prompts_json FROM interview_topics WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
        .all()
      const insertQ = database.prepare(
        'INSERT INTO interview_questions (content, sort_order, is_active) VALUES (?, ?, 1)'
      )
      let order = 0
      for (const t of topics) {
        let prompts = []
        try {
          const parsed = JSON.parse(t.prompts_json || '[]')
          if (Array.isArray(parsed)) prompts = parsed.map(String).map((s) => s.trim()).filter(Boolean)
        } catch {
          prompts = []
        }
        if (!prompts.length && t.title) prompts = [String(t.title).trim()]
        for (const q of prompts) {
          insertQ.run(q, ++order)
        }
      }
    }
  },
  {
    version: 5,
    up(database) {
      // 录音人归属到具体批次：历史「不限批次」的录音人归入最早批次，避免后台按批次管理时不可见
      database.exec(`
        UPDATE speakers
        SET batch_id = (SELECT id FROM batches ORDER BY id ASC LIMIT 1)
        WHERE batch_id IS NULL AND EXISTS (SELECT 1 FROM batches);
      `)
    }
  }
]

export function runMigrations() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `)

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all()
  const applied = new Set(appliedRows.map((r) => r.version))

  // 迁移期间关闭外键检查（words 表重建等需要），完成后恢复
  db.exec('PRAGMA foreign_keys = OFF;')
  for (const m of MIGRATIONS) {
    if (!applied.has(m.version)) {
      db.exec('BEGIN')
      try {
        m.up(db)
        db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(m.version)
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        db.exec('PRAGMA foreign_keys = ON;')
        throw err
      }
    }
  }
  db.exec('PRAGMA foreign_keys = ON;')

  // Ensure default settings exist
  const defaultSettings = {
    admin_passcode: process.env.ADMIN_PASSCODE || '2026',
    milestone_interval: '30',
    project_title: '方言 Swadesh 200 词方言语料采集'
  }

  const upsert = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  )
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsert.run(k, String(v))
  }
}

export function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  return row ? row.value : fallback
}

export function setSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, datetime('now', 'localtime'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value))
}
