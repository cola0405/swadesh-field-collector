import fs from 'node:fs'
import path from 'node:path'
import { db, runMigrations } from './db.js'
import { SAMPLES_DIR } from './utils/paths.js'

runMigrations()

// Default batch
const existingBatch = db.prepare('SELECT id FROM batches WHERE code = ?').get('B2026_01')
let batchId
if (!existingBatch) {
  const res = db
    .prepare(
      `INSERT INTO batches (code, name, location, dialect_label, milestone_interval, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`
    )
    .run('B2026_01', '2026 示范村方言语料采集试点批次', '示例村·东片区', '本地土话（示例）', 30)
  batchId = Number(res.lastInsertRowid)
} else {
  batchId = existingBatch.id
}

// Default speakers
const defaultSpeakers = [
  { code: 'SPK01', name: '张伯（示例）', gender: '男', age_group: '65+岁', accent_note: '老派本村口音' },
  { code: 'SPK02', name: '李阿姨（示例）', gender: '女', age_group: '50-64岁', accent_note: '中派口音，常与镇上往来' },
  { code: 'SPK03', name: '小王（示例）', gender: '男', age_group: '20-34岁', accent_note: '新派口音，普通话流利' }
]

const insertSpeaker = db.prepare(`
  INSERT OR IGNORE INTO speakers (code, name, gender, age_group, accent_note, batch_id, is_active)
  VALUES (?, ?, ?, ?, ?, ?, 1)
`)
for (const s of defaultSpeakers) {
  insertSpeaker.run(s.code, s.name, s.gender, s.age_group, s.accent_note, batchId)
}

// Seed sample Swadesh words
const swadeshPath = path.join(SAMPLES_DIR, 'swadesh_sample.json')
if (fs.existsSync(swadeshPath)) {
  const words = JSON.parse(fs.readFileSync(swadeshPath, 'utf8'))
  const insertWord = db.prepare(`
    INSERT OR IGNORE INTO words (code, headword, category, hint, example_sentence, sort_order, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `)
  words.forEach((w, idx) => {
    insertWord.run(
      w.code,
      w.headword,
      w.category || '通用',
      w.hint || '',
      w.example_sentence || '',
      idx + 1
    )
  })
}

// Seed sample interview topics
const topicsPath = path.join(SAMPLES_DIR, 'interview_topics.json')
if (fs.existsSync(topicsPath)) {
  const topics = JSON.parse(fs.readFileSync(topicsPath, 'utf8'))
  const insertTopic = db.prepare(`
    INSERT OR IGNORE INTO interview_topics (code, title, stage_label, prompts_json, follow_ups_json, tips, sort_order, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `)
  topics.forEach((t, idx) => {
    insertTopic.run(
      t.code,
      t.title,
      t.stage_label || '常规',
      JSON.stringify(t.prompts || []),
      JSON.stringify(t.follow_ups || []),
      t.tips || '',
      idx + 1
    )
  })
}

console.log('Seed completed cleanly.')
