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

function getDefaultListId() {
  const first = db.prepare('SELECT id FROM word_lists ORDER BY sort_order ASC, id ASC LIMIT 1').get()
  return first ? first.id : null
}

function resolveListId(raw) {
  if (raw === undefined || raw === null || raw === '') return getDefaultListId()
  const id = Number(raw)
  if (!id) return getDefaultListId()
  const row = db.prepare('SELECT id FROM word_lists WHERE id = ?').get(id)
  return row ? row.id : null
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function generateBatchCode() {
  const d = new Date()
  const ymd = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`
  let seq = 1
  let code = ''
  do {
    code = `B${ymd}_${pad2(seq++)}`
  } while (db.prepare('SELECT id FROM batches WHERE code = ?').get(code))
  return code
}

function generateSpeakerCode() {
  const rows = db.prepare("SELECT code FROM speakers WHERE code LIKE 'SPK%'").all()
  let max = 0
  for (const r of rows) {
    const m = /^SPK(\d+)$/i.exec(String(r.code || ''))
    if (m) max = Math.max(max, Number(m[1]))
  }
  let next = max + 1
  let code = ''
  do {
    code = `SPK${String(next++).padStart(2, '0')}`
  } while (db.prepare('SELECT id FROM speakers WHERE code = ?').get(code))
  return code
}

router.get('/overview', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const listId = req.query.listId ? Number(req.query.listId) : null

  const activeWords = listId
    ? db
        .prepare('SELECT id, code, headword, category, example_sentence, sort_order FROM words WHERE is_active = 1 AND list_id = ? ORDER BY sort_order ASC, id ASC')
        .all(listId)
    : db
        .prepare('SELECT id, code, headword, category, example_sentence, sort_order FROM words WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
        .all()
  const sentenceWords = activeWords.filter((w) => String(w.example_sentence || '').trim())

  const batchFilter = batchId ? 'AND r.batch_id = ?' : ''
  const listFilter = listId ? 'AND r.word_id IN (SELECT id FROM words WHERE list_id = ?)' : ''
  const baseFilter = `${batchFilter} ${listFilter}`
  const baseParams = [...(batchId ? [batchId] : []), ...(listId ? [listId] : [])]

  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN r.soft_deleted = 0 AND r.status = 'recorded' THEN 1 ELSE 0 END) AS recorded_takes,
         SUM(CASE WHEN r.soft_deleted = 0 AND r.status = 'skipped' THEN 1 ELSE 0 END) AS skipped_takes,
         SUM(CASE WHEN r.soft_deleted = 1 THEN 1 ELSE 0 END) AS trashed_takes
       FROM recordings r
       WHERE 1=1 ${baseFilter}`
    )
    .get(...baseParams)

  const coveredWordRows = db
    .prepare(
      `SELECT DISTINCT r.word_id FROM recordings r
       WHERE r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'word' ${baseFilter}`
    )
    .all(...baseParams)
  const coveredSet = new Set(coveredWordRows.map((r) => r.word_id))
  const missingWords = activeWords.filter((w) => !coveredSet.has(w.id))

  const coveredSentenceRows = db
    .prepare(
      `SELECT DISTINCT r.word_id FROM recordings r
       WHERE r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'sentence' ${baseFilter}`
    )
    .all(...baseParams)
  const coveredSentenceSet = new Set(coveredSentenceRows.map((r) => r.word_id))
  const coveredSentences = sentenceWords.filter((w) => coveredSentenceSet.has(w.id)).length

  const skippedOnlyRows = db
    .prepare(
      `SELECT DISTINCT r.word_id FROM recordings r
       WHERE r.soft_deleted = 0 AND r.status = 'skipped' AND r.item_type = 'word' ${baseFilter}`
    )
    .all(...baseParams)
  const skippedSet = new Set(skippedOnlyRows.map((r) => r.word_id))

  const speakerBatchCond = batchId ? 'AND r.batch_id = ?' : ''
  const speakerListCond = listId ? 'AND r.word_id IN (SELECT id FROM words WHERE list_id = ?)' : ''
  const condParams = [...(batchId ? [batchId] : []), ...(listId ? [listId] : [])]
  const speakerParams = [...condParams, ...condParams, ...condParams, ...condParams, ...(batchId ? [batchId] : [])]
  const speakers = db
    .prepare(
      `SELECT s.id, s.code, s.name, s.gender, s.age_group, s.accent_note, s.batch_id, s.word_list_id, s.is_active,
              b.name AS batch_name,
              COUNT(DISTINCT CASE WHEN r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'word' ${speakerBatchCond} ${speakerListCond} THEN r.word_id END) AS recorded_words,
              COUNT(DISTINCT CASE WHEN r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'sentence' ${speakerBatchCond} ${speakerListCond} THEN r.word_id END) AS recorded_sentences,
              COUNT(DISTINCT CASE WHEN r.soft_deleted = 0 AND r.status = 'skipped' AND r.item_type = 'word' ${speakerBatchCond} ${speakerListCond} THEN r.word_id END) AS skipped_words,
              SUM(CASE WHEN r.soft_deleted = 0 AND r.status = 'recorded' ${speakerBatchCond} ${speakerListCond} THEN 1 ELSE 0 END) AS total_takes
       FROM speakers s
       LEFT JOIN batches b ON b.id = s.batch_id
       LEFT JOIN recordings r ON r.speaker_id = s.id
       WHERE s.is_active = 1 ${batchId ? 'AND s.batch_id = ?' : ''}
       GROUP BY s.id
       ORDER BY s.id ASC`
    )
    .all(...speakerParams)

  const noteFilter = batchId ? 'WHERE batch_id = ?' : ''
  const noteCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM interview_notes ${noteFilter}`)
    .get(...(batchId ? [batchId] : []))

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

// ---------- Word lists ----------
router.get('/word-lists', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const batchCond = batchId ? 'AND r.batch_id = ?' : ''
  const params = batchId ? [batchId, batchId] : []
  const rows = db
    .prepare(
      `SELECT wl.*,
              (SELECT COUNT(*) FROM words w WHERE w.list_id = wl.id AND w.is_active = 1) AS word_count,
              (SELECT COUNT(*) FROM words w WHERE w.list_id = wl.id) AS total_word_count,
              (SELECT COUNT(DISTINCT r.word_id)
                 FROM recordings r JOIN words w ON w.id = r.word_id
                WHERE w.list_id = wl.id AND w.is_active = 1
                  AND r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'word' ${batchCond}) AS covered_count,
              (SELECT COUNT(*) FROM words w WHERE w.list_id = wl.id AND w.is_active = 1
                  AND NOT EXISTS (
                    SELECT 1 FROM recordings r
                     WHERE r.word_id = w.id AND r.soft_deleted = 0 AND r.status = 'recorded'
                       AND r.item_type = 'word' ${batchCond}
                  )) AS missing_count
       FROM word_lists wl
       ORDER BY wl.sort_order ASC, wl.id ASC`
    )
    .all(...params)
  res.json({ wordLists: rows })
})

// 针对单个词表的漏词排查：列出尚未录到有效词汇录音的词条，并附带「谁标记过跳过 / 原因」
router.get('/word-lists/:id/coverage', (req, res) => {
  const id = Number(req.params.id)
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const list = db.prepare('SELECT id, code, name FROM word_lists WHERE id = ?').get(id)
  if (!list) return res.status(404).json({ error: '词表不存在' })

  const words = db
    .prepare(
      `SELECT id, code, headword, category, sort_order
       FROM words WHERE list_id = ? AND is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all(id)

  const batchCond = batchId ? 'AND r.batch_id = ?' : ''
  const params = batchId ? [id, batchId] : [id]

  const recordedRows = db
    .prepare(
      `SELECT DISTINCT r.word_id
       FROM recordings r JOIN words w ON w.id = r.word_id
       WHERE w.list_id = ? AND w.is_active = 1
         AND r.soft_deleted = 0 AND r.status = 'recorded' AND r.item_type = 'word' ${batchCond}`
    )
    .all(...params)
  const coveredSet = new Set(recordedRows.map((r) => r.word_id))

  const skippedRows = db
    .prepare(
      `SELECT r.word_id, r.skip_reason, r.note,
              s.id AS speaker_id, s.code AS speaker_code, s.name AS speaker_name
       FROM recordings r
       JOIN speakers s ON s.id = r.speaker_id
       JOIN words w ON w.id = r.word_id
       WHERE w.list_id = ? AND w.is_active = 1
         AND r.soft_deleted = 0 AND r.status = 'skipped' AND r.item_type = 'word' ${batchCond}
       ORDER BY s.id ASC, r.id DESC`
    )
    .all(...params)
  const skippedByWord = new Map()
  for (const s of skippedRows) {
    if (!skippedByWord.has(s.word_id)) skippedByWord.set(s.word_id, [])
    const arr = skippedByWord.get(s.word_id)
    // 同一录音人对同一词条可能多次跳过，只保留最新一条，避免排查信息重复
    if (!arr.some((x) => x.speaker_id === s.speaker_id)) {
      arr.push({
        speaker_id: s.speaker_id,
        speaker_code: s.speaker_code,
        speaker_name: s.speaker_name,
        skip_reason: s.skip_reason || '',
        note: s.note || ''
      })
    }
  }

  const missingWords = words
    .filter((w) => !coveredSet.has(w.id))
    .map((w) => ({ ...w, skipped: skippedByWord.get(w.id) || [] }))

  res.json({
    listId: id,
    listCode: list.code,
    listName: list.name,
    batchId,
    totalWords: words.length,
    coveredCount: words.length - missingWords.length,
    missingCount: missingWords.length,
    skippedOnlyCount: missingWords.filter((w) => w.skipped.length > 0).length,
    missingWords
  })
})

router.post('/word-lists', (req, res) => {
  const name = String(req.body?.name || '').trim()
  const description = String(req.body?.description || '').trim()
  const sortOrder = Number(req.body?.sort_order) || 0
  let code = String(req.body?.code || '').trim()
  if (!name) return res.status(400).json({ error: '词表名称必填' })
  if (!code) {
    const count = Number(db.prepare('SELECT COUNT(*) AS cnt FROM word_lists').get()?.cnt) || 0
    code = `WL${String(count + 1).padStart(2, '0')}`
    let suffix = 1
    while (db.prepare('SELECT id FROM word_lists WHERE code = ?').get(code)) {
      code = `WL${String(count + 1).padStart(2, '0')}_${suffix++}`
    }
  }
  try {
    const info = db
      .prepare('INSERT INTO word_lists (code, name, description, sort_order, is_active) VALUES (?, ?, ?, ?, 1)')
      .run(code, name, description, sortOrder)
    res.json({ ok: true, wordList: db.prepare('SELECT * FROM word_lists WHERE id = ?').get(Number(info.lastInsertRowid)) })
  } catch {
    res.status(400).json({ error: '词表编号已存在' })
  }
})

router.put('/word-lists/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM word_lists WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '词表不存在' })

  const nextCode = req.body.code !== undefined ? String(req.body.code || '').trim() : existing.code
  const nextName = req.body.name !== undefined ? String(req.body.name || '').trim() : existing.name
  if (!nextCode || !nextName) return res.status(400).json({ error: '词表编号与名称必填' })
  try {
    db.prepare(
      `UPDATE word_lists
       SET code = ?, name = ?, description = ?, sort_order = ?, is_active = ?
       WHERE id = ?`
    ).run(
      nextCode,
      nextName,
      req.body.description !== undefined ? String(req.body.description || '').trim() : existing.description,
      Number(req.body.sort_order ?? existing.sort_order) || 0,
      req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
      id
    )
    res.json({ ok: true, wordList: db.prepare('SELECT * FROM word_lists WHERE id = ?').get(id) })
  } catch {
    res.status(400).json({ error: '词表编号已存在或参数无效' })
  }
})

router.delete('/word-lists/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM word_lists WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '词表不存在' })

  const totalLists = Number(db.prepare('SELECT COUNT(*) AS cnt FROM word_lists').get()?.cnt) || 0
  if (totalLists <= 1) return res.status(400).json({ error: '至少需要保留一个词表' })

  const usedByBatch = Number(db.prepare('SELECT COUNT(*) AS cnt FROM batches WHERE word_list_id = ?').get(id)?.cnt) || 0
  const usedBySpeaker = Number(db.prepare('SELECT COUNT(*) AS cnt FROM speakers WHERE word_list_id = ?').get(id)?.cnt) || 0
  if (usedByBatch || usedBySpeaker) {
    return res.status(400).json({ error: '该词表已被批次或录音人指定使用，请先改绑后再删除' })
  }
  const recCount = Number(
    db.prepare('SELECT COUNT(*) AS cnt FROM recordings WHERE word_id IN (SELECT id FROM words WHERE list_id = ?)').get(id)?.cnt
  ) || 0
  if (recCount) {
    return res.status(400).json({ error: '该词表下已有录音/跳过记录，无法删除' })
  }

  db.prepare('DELETE FROM words WHERE list_id = ?').run(id)
  db.prepare('DELETE FROM word_lists WHERE id = ?').run(id)
  res.json({ ok: true })
})

// Batches
router.get('/batches', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT b.*, wl.name AS word_list_name, wl.code AS word_list_code
       FROM batches b
       LEFT JOIN word_lists wl ON wl.id = b.word_list_id
       ORDER BY b.id DESC`
    )
    .all()
  res.json({ batches: rows })
})

router.post('/batches', (req, res) => {
  let code = String(req.body?.code || '').trim()
  const name = String(req.body?.name || '').trim()
  const location = String(req.body?.location || '').trim()
  const dialectLabel = String(req.body?.dialect_label || '').trim()
  const defaultMilestone = Number(getSetting('milestone_interval', '30')) || 30
  const milestoneInterval = Math.max(5, Number(req.body?.milestone_interval) || defaultMilestone)
  const wordListId = resolveListId(req.body?.word_list_id)

  if (!name) return res.status(400).json({ error: '批次名称必填' })
  if (!wordListId) return res.status(400).json({ error: '指定的词表不存在' })
  if (!code) code = generateBatchCode()
  try {
    const info = db
      .prepare(
        `INSERT INTO batches (code, name, location, dialect_label, milestone_interval, word_list_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      )
      .run(code, name, location, dialectLabel, milestoneInterval, wordListId)
    res.json({ ok: true, batch: db.prepare('SELECT * FROM batches WHERE id = ?').get(Number(info.lastInsertRowid)) })
  } catch {
    res.status(400).json({ error: '批次编号已存在或参数无效' })
  }
})

router.put('/batches/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM batches WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '批次不存在' })

  const nextCode = req.body.code !== undefined ? String(req.body.code || '').trim() : existing.code
  const nextName = req.body.name !== undefined ? String(req.body.name || '').trim() : existing.name
  if (!nextCode || !nextName) return res.status(400).json({ error: '批次编号和名称必填' })

  let nextListId = existing.word_list_id
  if (req.body.word_list_id !== undefined) {
    nextListId = resolveListId(req.body.word_list_id)
    if (!nextListId) return res.status(400).json({ error: '指定的词表不存在' })
  }

  try {
    db.prepare(
      `UPDATE batches
       SET code = ?, name = ?, location = ?, dialect_label = ?, milestone_interval = ?, word_list_id = ?, is_active = ?
       WHERE id = ?`
    ).run(
      nextCode,
      nextName,
      req.body.location !== undefined ? String(req.body.location || '').trim() : existing.location,
      req.body.dialect_label !== undefined ? String(req.body.dialect_label || '').trim() : existing.dialect_label,
      Math.max(5, Number(req.body.milestone_interval ?? existing.milestone_interval) || 30),
      nextListId,
      req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
      id
    )
    res.json({ ok: true, batch: db.prepare('SELECT * FROM batches WHERE id = ?').get(id) })
  } catch {
    res.status(400).json({ error: '批次编号已存在或参数无效' })
  }
})

// Speakers
router.get('/speakers', (_req, res) => {
  const rows = db
    .prepare(
      `SELECT s.*, b.name AS batch_name, b.code AS batch_code,
              wl.name AS word_list_name, wl.code AS word_list_code
       FROM speakers s
       LEFT JOIN batches b ON b.id = s.batch_id
       LEFT JOIN word_lists wl ON wl.id = s.word_list_id
       ORDER BY s.id ASC`
    )
    .all()
  res.json({ speakers: rows })
})

router.post('/speakers', (req, res) => {
  let code = String(req.body?.code || '').trim()
  const name = String(req.body?.name || '').trim()
  const gender = String(req.body?.gender || '').trim()
  const ageGroup = String(req.body?.age_group || '').trim()
  const accentNote = String(req.body?.accent_note || '').trim()
  const batchId = req.body?.batch_id ? Number(req.body.batch_id) : null
  let wordListId = null
  if (req.body?.word_list_id) {
    wordListId = resolveListId(req.body.word_list_id)
    if (!wordListId) return res.status(400).json({ error: '指定的词表不存在' })
  }

  if (!name) return res.status(400).json({ error: '录音人姓名必填' })
  if (!batchId) return res.status(400).json({ error: '请先选择所属批次' })
  const batchRow = db.prepare('SELECT id FROM batches WHERE id = ?').get(batchId)
  if (!batchRow) return res.status(400).json({ error: '所属批次不存在' })
  if (!code) code = generateSpeakerCode()
  try {
    const info = db
      .prepare(
        `INSERT INTO speakers (code, name, gender, age_group, accent_note, batch_id, word_list_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(code, name, gender, ageGroup, accentNote, batchId, wordListId)
    res.json({ ok: true, speaker: db.prepare('SELECT * FROM speakers WHERE id = ?').get(Number(info.lastInsertRowid)) })
  } catch {
    res.status(400).json({ error: '录音人编号已存在或参数无效' })
  }
})

router.put('/speakers/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM speakers WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '录音人不存在' })

  const nextCode = req.body.code !== undefined ? String(req.body.code || '').trim() : existing.code
  const nextName = req.body.name !== undefined ? String(req.body.name || '').trim() : existing.name
  if (!nextCode || !nextName) return res.status(400).json({ error: '录音人编号与姓名必填' })

  let nextListId = existing.word_list_id
  if (req.body.word_list_id !== undefined) {
    nextListId = req.body.word_list_id ? resolveListId(req.body.word_list_id) : null
    if (req.body.word_list_id && !nextListId) return res.status(400).json({ error: '指定的词表不存在' })
  }

  try {
    db.prepare(
      `UPDATE speakers
       SET code = ?, name = ?, gender = ?, age_group = ?, accent_note = ?, batch_id = ?, word_list_id = ?, is_active = ?
       WHERE id = ?`
    ).run(
      nextCode,
      nextName,
      req.body.gender !== undefined ? String(req.body.gender || '').trim() : existing.gender,
      req.body.age_group !== undefined ? String(req.body.age_group || '').trim() : existing.age_group,
      req.body.accent_note !== undefined ? String(req.body.accent_note || '').trim() : existing.accent_note,
      req.body.batch_id === undefined ? existing.batch_id : req.body.batch_id ? Number(req.body.batch_id) : null,
      nextListId,
      req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
      id
    )
    res.json({ ok: true, speaker: db.prepare('SELECT * FROM speakers WHERE id = ?').get(id) })
  } catch {
    res.status(400).json({ error: '录音人编号已存在或参数无效' })
  }
})

// Words (Lexicon) — scoped by word list
router.get('/words', (req, res) => {
  const listId = req.query.listId ? Number(req.query.listId) : null
  const rows = listId
    ? db
        .prepare(
          `SELECT w.*, wl.name AS list_name, wl.code AS list_code
           FROM words w
           LEFT JOIN word_lists wl ON wl.id = w.list_id
           WHERE w.list_id = ?
           ORDER BY w.sort_order ASC, w.id ASC`
        )
        .all(listId)
    : db
        .prepare(
          `SELECT w.*, wl.name AS list_name, wl.code AS list_code
           FROM words w
           LEFT JOIN word_lists wl ON wl.id = w.list_id
           ORDER BY w.list_id ASC, w.sort_order ASC, w.id ASC`
        )
        .all()
  res.json({ words: rows })
})

router.post('/words', (req, res) => {
  const code = String(req.body?.code || '').trim()
  const headword = String(req.body?.headword || '').trim()
  const category = String(req.body?.category || '通用').trim()
  const hint = String(req.body?.hint || '').trim()
  const exampleSentence = String(req.body?.example_sentence || '').trim()
  const listId = resolveListId(req.body?.list_id)

  if (!code || !headword) return res.status(400).json({ error: '词目编号和词目必填' })
  if (!listId) return res.status(400).json({ error: '所属词表不存在' })
  // 未指定排序时追加到词表末尾，避免默认 0 排到最前面
  const hasSort = req.body?.sort_order !== undefined && req.body?.sort_order !== null && req.body?.sort_order !== ''
  const sortOrder = hasSort
    ? Number(req.body.sort_order) || 0
    : (Number(db.prepare('SELECT MAX(sort_order) AS max_order FROM words WHERE list_id = ?').get(listId)?.max_order) || 0) + 1
  try {
    const info = db
      .prepare(
        `INSERT INTO words (list_id, code, headword, category, hint, example_sentence, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(listId, code, headword, category, hint, exampleSentence, sortOrder)
    res.json({ ok: true, word: db.prepare('SELECT * FROM words WHERE id = ?').get(Number(info.lastInsertRowid)) })
  } catch {
    res.status(400).json({ error: '该词表下词目编号已存在' })
  }
})

router.put('/words/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM words WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '词条不存在' })

  const nextCode = req.body.code !== undefined ? String(req.body.code || '').trim() : existing.code
  const nextHeadword =
    req.body.headword !== undefined ? String(req.body.headword || '').trim() : existing.headword
  if (!nextCode || !nextHeadword) return res.status(400).json({ error: '词目编号和词目必填' })

  try {
    db.prepare(
      `UPDATE words
       SET code = ?, headword = ?, category = ?, hint = ?, example_sentence = ?, sort_order = ?, is_active = ?
       WHERE id = ?`
    ).run(
      nextCode,
      nextHeadword,
      req.body.category !== undefined ? String(req.body.category || '').trim() : existing.category,
      req.body.hint !== undefined ? String(req.body.hint || '').trim() : existing.hint,
      req.body.example_sentence !== undefined
        ? String(req.body.example_sentence || '').trim()
        : existing.example_sentence,
      Number(req.body.sort_order ?? existing.sort_order),
      req.body.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
      id
    )
    res.json({ ok: true, word: db.prepare('SELECT * FROM words WHERE id = ?').get(id) })
  } catch {
    res.status(400).json({ error: '该词表下词目编号已存在' })
  }
})

router.delete('/words/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT id FROM words WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '词条不存在' })
  const recCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM recordings WHERE word_id = ?').get(id)?.cnt) || 0
  if (recCount) {
    return res.status(400).json({ error: '该词条已有录音/跳过记录，无法删除，可改为停用' })
  }
  db.prepare('DELETE FROM words WHERE id = ?').run(id)
  res.json({ ok: true })
})

// 把选中的词条编入（移入 / 复制到）另一个词表，支持单条与批量
router.post('/words/transfer', (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean))]
  const targetListId = Number(req.body?.targetListId ?? req.body?.target_list_id)
  const mode = req.body?.mode === 'copy' ? 'copy' : 'move'

  if (!ids.length) return res.status(400).json({ error: '请先选择词条' })
  const target = db.prepare('SELECT id, name FROM word_lists WHERE id = ?').get(targetListId)
  if (!target) return res.status(400).json({ error: '目标词表不存在' })

  const rows = ids
    .map((id) => db.prepare('SELECT * FROM words WHERE id = ?').get(id))
    .filter(Boolean)
  if (!rows.length) return res.status(400).json({ error: '所选词条不存在' })
  // 保持词条原本的展示顺序（同一来源词表内按 sort_order）
  rows.sort((a, b) => a.list_id - b.list_id || a.sort_order - b.sort_order || a.id - b.id)

  let nextOrder =
    Number(db.prepare('SELECT MAX(sort_order) AS max_order FROM words WHERE list_id = ?').get(targetListId)?.max_order) || 0
  const findConflict = db.prepare('SELECT id FROM words WHERE list_id = ? AND code = ?')
  const result = { mode, targetListId, moved: 0, copied: 0, skipped: [] }

  db.exec('BEGIN')
  try {
    for (const w of rows) {
      if (mode === 'move' && w.list_id === targetListId) {
        result.skipped.push({ id: w.id, code: w.code, headword: w.headword, reason: '已在目标词表' })
        continue
      }
      if (findConflict.get(targetListId, w.code)) {
        result.skipped.push({
          id: w.id,
          code: w.code,
          headword: w.headword,
          reason: mode === 'copy' ? '目标词表已有同编号词条' : '目标词表已有同编号词条，未移动'
        })
        continue
      }
      nextOrder += 1
      if (mode === 'move') {
        db.prepare('UPDATE words SET list_id = ?, sort_order = ? WHERE id = ?').run(targetListId, nextOrder, w.id)
        result.moved += 1
      } else {
        db.prepare(
          `INSERT INTO words (list_id, code, headword, category, hint, example_sentence, sort_order, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(targetListId, w.code, w.headword, w.category, w.hint, w.example_sentence, nextOrder, w.is_active)
        result.copied += 1
      }
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  res.json({ ok: true, ...result })
})

// 批量删除词条：已有录音/跳过记录的词条自动跳过，避免破坏历史数据
router.post('/words/batch-delete', (req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean))]
  if (!ids.length) return res.status(400).json({ error: '请先选择词条' })

  const result = { deleted: 0, skipped: [] }
  const recStmt = db.prepare('SELECT COUNT(*) AS cnt FROM recordings WHERE word_id = ?')
  db.exec('BEGIN')
  try {
    for (const id of ids) {
      const row = db.prepare('SELECT id, code, headword FROM words WHERE id = ?').get(id)
      if (!row) continue
      const recCount = Number(recStmt.get(id)?.cnt) || 0
      if (recCount) {
        result.skipped.push({ ...row, reason: `已有 ${recCount} 条录音/跳过记录` })
        continue
      }
      db.prepare('DELETE FROM words WHERE id = ?').run(id)
      result.deleted += 1
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  res.json({ ok: true, ...result })
})

router.post('/words/import', (req, res) => {
  const items = Array.isArray(req.body?.words) ? req.body.words : []
  if (!items.length) return res.status(400).json({ error: '未提供词表数组' })
  const listId = resolveListId(req.body?.listId ?? req.body?.list_id)
  if (!listId) return res.status(400).json({ error: '所属词表不存在' })

  const stmt = db.prepare(`
    INSERT INTO words (list_id, code, headword, category, hint, example_sentence, sort_order, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(list_id, code) DO UPDATE SET
      headword = excluded.headword,
      category = excluded.category,
      hint = excluded.hint,
      example_sentence = excluded.example_sentence,
      sort_order = excluded.sort_order,
      is_active = 1
  `)

  const baseOrder =
    Number(db.prepare('SELECT MAX(sort_order) AS max_order FROM words WHERE list_id = ?').get(listId)?.max_order) || 0
  let count = 0
  db.exec('BEGIN')
  try {
    items.forEach((w, idx) => {
      const code = String(w.code || `SW${String(idx + 1).padStart(3, '0')}`).trim()
      const headword = String(w.headword || w.word || '').trim()
      if (!headword) return
      stmt.run(
        listId,
        code,
        headword,
        String(w.category || '通用').trim(),
        String(w.hint || '').trim(),
        String(w.example_sentence || w.example || '').trim(),
        Number(w.sort_order ?? baseOrder + idx + 1)
      )
      count++
    })
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  res.json({ ok: true, imported: count, listId })
})

// Recordings QC & Recycle bin
router.get('/recordings', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const speakerId = req.query.speakerId ? Number(req.query.speakerId) : null
  const wordId = req.query.wordId ? Number(req.query.wordId) : null
  const listId = req.query.listId ? Number(req.query.listId) : null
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
  if (listId) {
    conditions.push('w.list_id = ?')
    params.push(listId)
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
              w.code AS word_code, w.headword AS word_headword, w.category AS word_category,
              w.list_id AS word_list_id, wl.name AS word_list_name
       FROM recordings r
       JOIN batches b ON b.id = r.batch_id
       JOIN speakers s ON s.id = r.speaker_id
       JOIN words w ON w.id = r.word_id
       LEFT JOIN word_lists wl ON wl.id = w.list_id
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

// ---------- Interview Questions (纯问题列表) ----------
router.get('/questions', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM interview_questions ORDER BY sort_order ASC, id ASC')
    .all()
  res.json({ questions: rows })
})

router.post('/questions', (req, res) => {
  const items = Array.isArray(req.body?.questions)
    ? req.body.questions
    : [req.body?.content]
  const cleaned = items.map((s) => String(s || '').trim()).filter(Boolean)
  if (!cleaned.length) return res.status(400).json({ error: '问题内容不能为空' })

  const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM interview_questions').get()
  let order = Number(maxRow?.max_order) || 0
  const stmt = db.prepare('INSERT INTO interview_questions (content, sort_order, is_active) VALUES (?, ?, 1)')
  const ids = []
  db.exec('BEGIN')
  try {
    for (const content of cleaned) {
      const info = stmt.run(content, ++order)
      ids.push(Number(info.lastInsertRowid))
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  res.json({ ok: true, id: ids[0], ids })
})

router.put('/questions/:id', (req, res) => {
  const id = Number(req.params.id)
  const existing = db.prepare('SELECT * FROM interview_questions WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: '问题不存在' })
  const content = req.body?.content !== undefined ? String(req.body.content || '').trim() : existing.content
  if (!content) return res.status(400).json({ error: '问题内容不能为空' })
  db.prepare(
    `UPDATE interview_questions
     SET content = ?, sort_order = ?, is_active = ?
     WHERE id = ?`
  ).run(
    content,
    Number(req.body?.sort_order ?? existing.sort_order) || 0,
    req.body?.is_active === undefined ? existing.is_active : req.body.is_active ? 1 : 0,
    id
  )
  res.json({ ok: true })
})

router.delete('/questions/:id', (req, res) => {
  db.prepare('DELETE FROM interview_questions WHERE id = ?').run(Number(req.params.id))
  res.json({ ok: true })
})

// Interview Notes
router.get('/notes', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const where = batchId ? 'WHERE n.batch_id = ?' : ''
  const notes = db
    .prepare(
      `SELECT n.*, b.name AS batch_name, s.name AS speaker_name,
              q.content AS question_title,
              COALESCE(q.content, t.title) AS topic_title
       FROM interview_notes n
       LEFT JOIN batches b ON b.id = n.batch_id
       LEFT JOIN speakers s ON s.id = n.speaker_id
       LEFT JOIN interview_topics t ON t.id = n.topic_id
       LEFT JOIN interview_questions q ON q.id = n.question_id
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
    const prev = Number(getSetting('milestone_interval', '30')) || 30
    const next = Math.max(5, Number(req.body.milestone_interval) || 30)
    setSetting('milestone_interval', next)
    // 全局里程碑间隔变更时同步到所有批次，确保采集端立即生效（单个批次仍可在“批次与录音人”中单独调整）
    if (next !== prev) {
      db.prepare('UPDATE batches SET milestone_interval = ?').run(next)
    }
  }
  if (req.body.new_passcode && String(req.body.new_passcode).trim().length >= 4) {
    setSetting('admin_passcode', String(req.body.new_passcode).trim())
  }
  res.json({ ok: true })
})

export default router
