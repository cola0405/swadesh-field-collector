import fs from 'node:fs'
import path from 'node:path'
import { db, runMigrations } from './db.js'
import { SAMPLES_DIR } from './utils/paths.js'

runMigrations()

// Default word list
let defaultList = db.prepare('SELECT id FROM word_lists ORDER BY id ASC LIMIT 1').get()
if (!defaultList) {
  const res = db
    .prepare(`INSERT INTO word_lists (code, name, description, sort_order, is_active) VALUES ('DEFAULT', '默认词表', '系统初始词表', 0, 1)`)
    .run()
  defaultList = { id: Number(res.lastInsertRowid) }
}
const defaultListId = defaultList.id

// Default batch
const existingBatch = db.prepare('SELECT id FROM batches WHERE code = ?').get('B2026_01')
let batchId
if (!existingBatch) {
  const res = db
    .prepare(
      `INSERT INTO batches (code, name, location, dialect_label, milestone_interval, word_list_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    )
    .run('B2026_01', '2026 示范村方言语料采集试点批次', '示例村·东片区', '本地土话（示例）', 30, defaultListId)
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

// Seed sample Swadesh words into the default list
const swadeshPath = path.join(SAMPLES_DIR, 'swadesh_sample.json')
if (fs.existsSync(swadeshPath)) {
  const words = JSON.parse(fs.readFileSync(swadeshPath, 'utf8'))
  const insertWord = db.prepare(`
    INSERT OR IGNORE INTO words (list_id, code, headword, category, hint, example_sentence, sort_order, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `)
  words.forEach((w, idx) => {
    insertWord.run(
      defaultListId,
      w.code,
      w.headword,
      w.category || '通用',
      w.hint || '',
      w.example_sentence || '',
      idx + 1
    )
  })
}

// Seed sample interview questions (pure question list)
const questionsPath = path.join(SAMPLES_DIR, 'interview_questions.json')
const legacyTopicsPath = path.join(SAMPLES_DIR, 'interview_topics.json')
let sampleQuestions = []
if (fs.existsSync(questionsPath)) {
  const list = JSON.parse(fs.readFileSync(questionsPath, 'utf8'))
  sampleQuestions = list.map((q) => (typeof q === 'string' ? q : q.content || q.question || '')).filter(Boolean)
} else if (fs.existsSync(legacyTopicsPath)) {
  const topics = JSON.parse(fs.readFileSync(legacyTopicsPath, 'utf8'))
  for (const t of topics) {
    const prompts = Array.isArray(t.prompts) ? t.prompts.filter(Boolean) : []
    if (prompts.length) sampleQuestions.push(...prompts)
    else if (t.title) sampleQuestions.push(t.title)
  }
}
const existingQ = db.prepare('SELECT COUNT(*) AS cnt FROM interview_questions').get()
if ((Number(existingQ?.cnt) || 0) === 0 && sampleQuestions.length) {
  const insertQ = db.prepare('INSERT INTO interview_questions (content, sort_order, is_active) VALUES (?, ?, 1)')
  sampleQuestions.forEach((q, idx) => insertQ.run(String(q).trim(), idx + 1))
}

console.log('Seed completed cleanly.')
