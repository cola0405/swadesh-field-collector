import fs from 'node:fs'
import path from 'node:path'
import { db, runMigrations } from './db.js'
import { SAMPLES_DIR } from './utils/paths.js'

runMigrations()

// Only initialize assignments in an empty project. Preserve field edits on reruns.
if (!db.prepare('SELECT 1 FROM batches UNION ALL SELECT 1 FROM speakers UNION ALL SELECT 1 FROM words LIMIT 1').get()) {
  const words = JSON.parse(fs.readFileSync(path.join(SAMPLES_DIR, 'swadesh_200.json'), 'utf8'))
  const speakerCount = 6
  const insertList = db.prepare('INSERT INTO word_lists (code, name, sort_order) VALUES (?, ?, ?)')
  const insertSpeaker = db.prepare('INSERT INTO speakers (code, name, batch_id, word_list_id) VALUES (?, ?, ?, ?)')
  const insertWord = db.prepare(`
    INSERT INTO words (list_id, code, headword, category, hint, example_sentence, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)

  db.exec('BEGIN')
  try {
    const batch = db.prepare("INSERT INTO batches (code, name) VALUES ('B2026_01', 'Swadesh 200 方言采集')").run()
    let start = 0
    for (let i = 0; i < speakerCount; i++) {
      const number = String(i + 1).padStart(2, '0')
      const size = Math.floor(words.length / speakerCount) + (i < words.length % speakerCount ? 1 : 0)
      const group = words.slice(start, start + size)
      const name = `采集人${number}（${group[0].code}–${group.at(-1).code}）`
      // The database migration already creates the first list.
      const list = i === 0
        ? db.prepare("UPDATE word_lists SET name = ?, description = '' WHERE code = 'DEFAULT' RETURNING id").get(name)
        : { id: insertList.run(`SW${number}`, name, i).lastInsertRowid }
      insertSpeaker.run(`SPK${number}`, `采集人${number}`, batch.lastInsertRowid, list.id)
      group.forEach((w, index) => {
        insertWord.run(list.id, w.code, w.headword, w.category, w.hint, w.example_sentence, index + 1)
      })
      start += size
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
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
