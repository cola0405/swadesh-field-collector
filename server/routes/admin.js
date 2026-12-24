import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { db, getSetting, setSetting } from '../db.js'
import { AUDIO_DIR } from '../utils/paths.js'

const router = express.Router()

export function requireAdmin(req, res, next) {
  const configured = getSetting('admin_passcode', '2026')
  const provided = String(
    req.headers['x-admin-passcode'] || req.query.passcode || req.body?.passcode || ''
  ).trim()

  if (!provided || provided !== configured) {
    return res.status(401).json({ error: '管理口令不正确或未解锁' })
  }
  next()
}

// Public endpoint to verify passcode (used by /admin login and device role unlock)
router.post('/verify', (req, res) => {
  const configured = getSetting('admin_passcode', '2026')
  const provided = String(req.body?.passcode || '').trim()
  if (provided && provided === configured) {
    return res.json({ ok: true })
  }
  return res.status(401).json({ ok: false, error: '管理口令错误' })
})

// Everything below requires admin passcode
router.use(requireAdmin)

function parseJsonArray(raw) {
  try {
    const val = JSON.parse(raw || '[]')
    return Array.isArray(val) ? val : []
  } catch {
    return []
  }
}

router.get('/overview', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const activeWords = db
    .prepare('SELECT id, code, headword, category, example_sentence, sort_order FROM words WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all()
  const sentenceWords = activeWords.filter((w) => String(w.example_sentence || '').trim())

  const batchFilter = batchId ? 'AND batch_id = ?' : ''
  const batchParams = batchId ? [batchId] : []

  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN soft_deleted = 0 AND status = 'recorded' THEN 1 ELSE 0 END) AS recorded_takes,
         SUM(CASE WHEN soft_deleted = 0 AND status = 'skipped' THEN 1 ELSE 0 END) AS skipped_takes,
         SUM(CASE WHEN soft_deleted = 1 THEN 1 ELSE 0 END) AS trashed_takes
       FROM recordings
       WHERE 1=1 ${batchFilter}`
    )
    .get(...batchParams)

  const coveredWordRows = db
    .prepare(
      `SELECT DISTINCT word_id FROM recordings
       WHERE soft_deleted = 0 AND status = 'recorded' AND item_type = 'word' ${batchFilter}`
    )
    .all(...batchParams)
  const coveredSet = new Set(coveredWordRows.map((r) => r.word_id))
  const missingWords = activeWords.filter((w) => !coveredSet.has(w.id))

  const coveredSentenceRows = db
    .prepare(
      `SELECT DISTINCT word_id FROM recordings
       WHERE soft_deleted = 0 AND status = 'recorded' AND item_type = 'sentence' ${batchFilter}`
    )
    .all(...batchParams)
  const coveredSentenceSet = new Set(coveredSentenceRows.map((r) => r.word_id))
  const coveredSentences = sentenceWords.filter((w) => coveredSentenceSet.has(w.id)).length

  const skippedOnlyRows = db
    .prepare(
      `SELECT DISTINCT word_id FROM recordings
       WHERE soft_deleted = 0 AND status = 'skipped' AND item_type = 'word' ${batchFilter}`
    )
    .all(...batchParams)
  const skippedSet = new Set(skippedOnlyRows.map((r) => r.word_id))

  const speakerBatchCond = batchId ? 'AND r.batch_id = ?' : ''
  const speakerParams = batchId ? [batchId, batchId, batchId, batchId] : []
  const speakers = db
    .prepare(
      `SELECT s.id, s.code, s.name, s.gender, s.age_group, s.accent_note, s.batch_id,
              COUNT(DISTINCT CASE WHEN r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'word' ${speakerBatchCond} THEN r.word_id END) AS recorded_words,
              COUNT(DISTINCT CASE WHEN r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'sentence' ${speakerBatchCond} THEN r.word_id END) AS recorded_sentences,
              COUNT(DISTINCT CASE WHEN r.soft_deleted = 0 AND r.status = 'skipped' AND r.item_type = 'word' ${speakerBatchCond} THEN r.word_id END) AS skipped_words,
              SUM(CASE WHEN r.soft_deleted = 0 AND r.status = 'recorded' ${speakerBatchCond} THEN 1 ELSE 0 END) AS total_takes
       FROM speakers s
       LEFT JOIN recordings r ON r.speaker_id = s.id
       WHERE s.is_active = 1
       GROUP BY s.id
       ORDER BY s.id ASC`
    )
    .all(...speakerParams)

  const noteCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM interview_notes WHERE 1=1 ${batchFilter}`)
    .get(...batchParams)

  res.json({
    totalWords: activeWords.length,
    coveredWords: coveredSet.size,
    missingWordsCount: missingWords.length,
    skippedWordsCount: [...skippedSet].filter((id) => !coveredSet.has(id)).length,
    totalSentences: sentenceWords.length,
    coveredSentences,
    sentenceCoveragePercent: sentenceWords.length ? Math.round((coveredSentences / sentenceWords.length) * 100) : 0,
    recordedTakes: Number(counts?.recorded_takes) || 0,
    skippedTakes: Number(counts?.skipped_takes) || 0,
    trashedTakes: Number(counts?.trashed_takes) || 0,
    noteCount: Number(noteCountRow?.cnt) || 0,
    coveragePercent: activeWords.length ? Math.round((coveredSet.size / activeWords.length) * 100) : 0,
    missingWords,
    speakers
  })
})

// Batches
router.get('/batches', (_req, res) => {
  const rows = db.prepare('SELECT * FROM batches ORDER BY id DESC').all()
  res.json({ batches: rows })
})

router.post('/batches', (req, res) => {
  const code = String(req.body?.code || '').trim()
  const name = String(req.body?.name || '').trim()
  const location = String(req.body?.location || '').trim()
  const dialectLabel = String(req.body?.dialect_label || '').trim()
  const milestoneInterval = Math.max(5, Number(req.body?.milestone_interval) || 30)

  if (!code || !name) return res.status(400).json({ error: '批次编号和名称必填' })
  try {
    const info = db
      .prepare(
        `INSERT INTO batches (code, name, location, dialect_label, milestone_interval, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
      .run(code, name, location, dialectLabel, milestoneInterval)
    res.json({ ok: true, batch: db.prepare('SELECT * FROM batches WHERE id = ?').get(Number(info.lastInsertRowid)) })
  } catch (err) {
    res.status(400).json({ error: '批次编号已存在或参数无效' })
  }
})

router.put('/batches/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM batches WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '批次不存在' })

  db.prepare(
    `UPDATE batches
     SET name = ?, location = ?, dialect_label = ?, milestone_interval = ?, is_active = ?
     WHERE id = ?`
  ).run(
    req.body.name ?? existing.name,
    req.body.location ?? existing.location,
    req.body.dialect_label ?? existing.dialect_label,
    Math.max(5, Number(req.body.milestone_interval ?? existing.milestone_interval) || 30),
    req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
    id
  )
  res.json({ ok: true, batch: db.prepare('SELECT * FROM batches WHERE id = ?').get(id) })
})

// Speakers
router.get('/speakers', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT s.*, b.name AS batch_name
       FROM speakers s
       LEFT JOIN batches b ON b.id = s.batch_id
       ORDER BY s.id ASC`
    )
    .all()
  res.json({ speakers: rows })
})

router.post('/speakers', (req, res) => {
  const code = String(req.body?.code || '').trim()
  const name = String(req.body?.name || '').trim()
  const gender = String(req.body?.gender || '').trim()
  const ageGroup = String(req.body?.age_group || '').trim()
  const accentNote = String(req.body?.accent_note || '').trim()
  const batchId = req.body?.batch_id ? Number(req.body.batch_id) : null

  if (!code || !name) return res.status(400).json({ error: '录音人编号与姓名必填' })
  try {
    const info = db
      .prepare(
        `INSERT INTO speakers (code, name, gender, age_group, accent_note, batch_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      )
      .run(code, name, gender, ageGroup, accentNote, batchId)
    res.json({ ok: true, speaker: db.prepare('SELECT * FROM speakers WHERE id = ?').get(Number(info.lastInsertRowid)) })
  } catch {
    res.status(400).json({ error: '录音人编号已存在或参数无效' })
  }
})

router.put('/speakers/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM speakers WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '录音人不存在' })

  db.prepare(
    `UPDATE speakers
     SET name = ?, gender = ?, age_group = ?, accent_note = ?, batch_id = ?, is_active = ?
     WHERE id = ?`
  ).run(
    req.body.name ?? existing.name,
    req.body.gender ?? existing.gender,
    req.body.age_group ?? existing.age_group,
    req.body.accent_note ?? existing.accent_note,
    req.body.batch_id === undefined ? existing.batch_id : req.body.batch_id ? Number(req.body.batch_id) : null,
    req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
    id
  )
  res.json({ ok: true, speaker: db.prepare('SELECT * FROM speakers WHERE id = ?').get(id) })
})

// Words (Lexicon)
router.get('/words', (_req, res) => {
  const rows = db.prepare('SELECT * FROM words ORDER BY sort_order ASC, id ASC').all()
  res.json({ words: rows })
})

router.post('/words', (req, res) => {
  const code = String(req.body?.code || '').trim()
  const headword = String(req.body?.headword || '').trim()
  const category = String(req.body?.category || '通用').trim()
  const hint = String(req.body?.hint || '').trim()
  const exampleSentence = String(req.body?.example_sentence || '').trim()
  const sortOrder = Number(req.body?.sort_order) || 0

  if (!code || !headword) return res.status(400).json({ error: '词目编号和词目必填' })
  try {
    const info = db
      .prepare(
        `INSERT INTO words (code, headword, category, hint, example_sentence, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      )
      .run(code, headword, category, hint, exampleSentence, sortOrder)
    res.json({ ok: true, word: db.prepare('SELECT * FROM words WHERE id = ?').get(Number(info.lastInsertRowid)) })
  } catch {
    res.status(400).json({ error: '词目编号已存在' })
  }
})

router.put('/words/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM words WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '词条不存在' })

  db.prepare(
    `UPDATE words
     SET headword = ?, category = ?, hint = ?, example_sentence = ?, sort_order = ?, is_active = ?
     WHERE id = ?`
  ).run(
    req.body.headword ?? existing.headword,
    req.body.category ?? existing.category,
    req.body.hint ?? existing.hint,
    req.body.example_sentence ?? existing.example_sentence,
    Number(req.body.sort_order ?? existing.sort_order),
    req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
    id
  )
  res.json({ ok: true, word: db.prepare('SELECT * FROM words WHERE id = ?').get(id) })
})

router.post('/words/import', (req, res) => {
  const items = Array.isArray(req.body?.words) ? req.body.words : []
  if (!items.length) return res.status(400).json({ error: '未提供词表数组' })

  const stmt = db.prepare(`
    INSERT INTO words (code, headword, category, hint, example_sentence, sort_order, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(code) DO UPDATE SET
      headword = excluded.headword,
      category = excluded.category,
      hint = excluded.hint,
      example_sentence = excluded.example_sentence,
      sort_order = excluded.sort_order,
      is_active = 1
  `)

  let count = 0
  db.exec('BEGIN')
  try {
    items.forEach((w, idx) => {
      const code = String(w.code || `SW${String(idx + 1).padStart(3, '0')}`).trim()
      const headword = String(w.headword || w.word || '').trim()
      if (!headword) return
      stmt.run(
        code,
        headword,
        String(w.category || '通用').trim(),
        String(w.hint || '').trim(),
        String(w.example_sentence || w.example || '').trim(),
        Number(w.sort_order ?? idx + 1)
      )
      count++
    })
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  res.json({ ok: true, imported: count })
})

// Recordings QC & Recycle bin
router.get('/recordings', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const speakerId = req.query.speakerId ? Number(req.query.speakerId) : null
  const wordId = req.query.wordId ? Number(req.query.wordId) : null
  const status = String(req.query.status || 'active') // active | recorded | skipped | trashed | all
  const q = String(req.query.q || '').trim()

  const conditions = []
  const params = []

  if (batchId) {
    conditions.push('r.batch_id = ?')
    params.push(batchId)
  }
  if (speakerId) {
    conditions.push('r.speaker_id = ?')
    params.push(speakerId)
  }
  if (wordId) {
    conditions.push('r.word_id = ?')
    params.push(wordId)
  }

  if (status === 'trashed') {
    conditions.push('r.soft_deleted = 1')
  } else if (status === 'recorded') {
    conditions.push("r.soft_deleted = 0 AND r.status = 'recorded'")
  } else if (status === 'skipped') {
    conditions.push("r.soft_deleted = 0 AND r.status = 'skipped'")
  } else if (status === 'active') {
    conditions.push('r.soft_deleted = 0')
  }

  if (q) {
    conditions.push('(w.headword LIKE ? OR w.code LIKE ? OR s.name LIKE ? OR r.skip_reason LIKE ? OR r.note LIKE ?)')
    const like = `%${q}%`
    params.push(like, like, like, like, like)
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const rows = db
    .prepare(
      `SELECT r.*,
              b.code AS batch_code, b.name AS batch_name,
              s.code AS speaker_code, s.name AS speaker_name,
              w.code AS word_code, w.headword AS word_headword, w.category AS word_category
       FROM recordings r
       JOIN batches b ON b.id = r.batch_id
       JOIN speakers s ON s.id = r.speaker_id
       JOIN words w ON w.id = r.word_id
       ${where}
       ORDER BY r.id DESC
       LIMIT 500`
    )
    .all(...params)

  res.json({ recordings: rows })
})

router.post('/recordings/:id/trash', (req, res) => {
  const id = Number(req.params.id)
  const reason = String(req.body?.reason || '后台质检移入回收站').trim().slice(0, 200)
  const info = db
    .prepare(
      `UPDATE recordings
       SET soft_deleted = 1, deleted_reason = ?, deleted_at = datetime('now', 'localtime')
       WHERE id = ?`
    )
    .run(reason, id)
  if (!info.changes) return res.status(404).json({ error: '记录不存在' })
  res.json({ ok: true })
})

router.post('/recordings/:id/restore', (req, res) => {
  const id = Number(req.params.id)
  const info = db
    .prepare(
      `UPDATE recordings
       SET soft_deleted = 0, deleted_reason = '', deleted_at = NULL
       WHERE id = ?`
    )
    .run(id)
  if (!info.changes) return res.status(404).json({ error: '记录不存在' })
  res.json({ ok: true })
})

router.delete('/recordings/:id', (req, res) => {
  const id = Number(req.params.id)
  const row = db.prepare('SELECT id, audio_rel_path, soft_deleted FROM recordings WHERE id = ?').get(id)
  if (!row) return res.status(404).json({ error: '记录不存在' })
  if (!row.soft_deleted) {
    return res.status(400).json({ error: '请先移入回收站（软删除），再执行彻底清理' })
  }

  db.prepare('DELETE FROM recordings WHERE id = ?').run(id)
  if (row.audio_rel_path) {
    const absPath = path.join(AUDIO_DIR, row.audio_rel_path)
    if (fs.existsSync(absPath)) {
      fs.rmSync(absPath, { force: true })
    }
  }
  res.json({ ok: true })
})

// Interview Topics CRUD
router.get('/topics', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM interview_topics ORDER BY sort_order ASC, id ASC')
    .all()
    .map((t) => ({
      ...t,
      prompts: parseJsonArray(t.prompts_json),
      follow_ups: parseJsonArray(t.follow_ups_json)
    }))
  res.json({ topics: rows })
})

router.post('/topics', (req, res) => {
  const code = String(req.body?.code || '').trim()
  const title = String(req.body?.title || '').trim()
  const stageLabel = String(req.body?.stage_label || '常规').trim()
  const prompts = Array.isArray(req.body?.prompts) ? req.body.prompts.map(String).filter(Boolean) : []
  const followUps = Array.isArray(req.body?.follow_ups) ? req.body.follow_ups.map(String).filter(Boolean) : []
  const tips = String(req.body?.tips || '').trim()
  const sortOrder = Number(req.body?.sort_order) || 0

  if (!code || !title) return res.status(400).json({ error: '话题编号与标题必填' })
  try {
    const info = db
      .prepare(
        `INSERT INTO interview_topics (code, title, stage_label, prompts_json, follow_ups_json, tips, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(code, title, stageLabel, JSON.stringify(prompts), JSON.stringify(followUps), tips, sortOrder)
    res.json({ ok: true, id: Number(info.lastInsertRowid) })
  } catch {
    res.status(400).json({ error: '话题编号已存在' })
  }
})

router.put('/topics/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM interview_topics WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '话题不存在' })

  const prompts = req.body.prompts !== undefined
    ? JSON.stringify(Array.isArray(req.body.prompts) ? req.body.prompts.map(String).filter(Boolean) : [])
    : existing.prompts_json
  const followUps = req.body.follow_ups !== undefined
    ? JSON.stringify(Array.isArray(req.body.follow_ups) ? req.body.follow_ups.map(String).filter(Boolean) : [])
    : existing.follow_ups_json

  db.prepare(
    `UPDATE interview_topics
     SET title = ?, stage_label = ?, prompts_json = ?, follow_ups_json = ?, tips = ?, sort_order = ?, is_active = ?
     WHERE id = ?`
  ).run(
    req.body.title ?? existing.title,
    req.body.stage_label ?? existing.stage_label,
    prompts,
    followUps,
    req.body.tips ?? existing.tips,
    Number(req.body.sort_order ?? existing.sort_order),
    req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
    id
  )
  res.json({ ok: true })
})

router.delete('/topics/:id', (req, res) => {
  const id = Number(req.params.id)
  db.prepare('DELETE FROM interview_topics WHERE id = ?').run(id)
  res.json({ ok: true })
})

// Interview Notes
router.get('/notes', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const where = batchId ? 'WHERE n.batch_id = ?' : ''
  const notes = db
    .prepare(
      `SELECT n.*, b.name AS batch_name, s.name AS speaker_name, t.title AS topic_title
       FROM interview_notes n
       LEFT JOIN batches b ON b.id = n.batch_id
       LEFT JOIN speakers s ON s.id = n.speaker_id
       LEFT JOIN interview_topics t ON t.id = n.topic_id
       ${where}
       ORDER BY n.id DESC`
    )
    .all(...(batchId ? [batchId] : []))
  res.json({ notes })
})

router.delete('/notes/:id', (req, res) => {
  db.prepare('DELETE FROM interview_notes WHERE id = ?').run(Number(req.params.id))
  res.json({ ok: true })
})

// Settings
router.get('/settings', (_req, res) => {
  res.json({
    project_title: getSetting('project_title', '方言 Swadesh 200 词方言语料采集'),
    milestone_interval: Number(getSetting('milestone_interval', '30')) || 30,
    admin_passcode_hint: '口令已设置（可在下方更新）'
  })
})

router.put('/settings', (req, res) => {
  if (req.body.project_title) {
    setSetting('project_title', String(req.body.project_title).trim())
  }
  if (req.body.milestone_interval) {
    setSetting('milestone_interval', Math.max(5, Number(req.body.milestone_interval) || 30))
  }
  if (req.body.new_passcode && String(req.body.new_passcode).trim().length >= 4) {
    setSetting('admin_passcode', String(req.body.new_passcode).trim())
  }
  res.json({ ok: true })
})

export default router
