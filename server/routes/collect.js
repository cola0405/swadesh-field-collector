import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import multer from 'multer'
import { db, getSetting } from '../db.js'
import { AUDIO_DIR, safeSegment, extFromMime } from '../utils/paths.js'

const router = express.Router()

const SKIP_REASONS = ['不会说', '无对应说法', '发音不确定', '其他']
const ITEM_TYPES = ['word', 'sentence']

function normalizeItemType(raw) {
  const val = String(raw || 'word').trim()
  return ITEM_TYPES.includes(val) ? val : 'word'
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024 // 50MB per take（原生 WAV 体积较大）
  }
})

router.get('/bootstrap', (_req, res) => {
  const batches = db
    .prepare(
      `SELECT b.id, b.code, b.name, b.location, b.dialect_label, b.milestone_interval,
              b.word_list_id, wl.name AS word_list_name
       FROM batches b
       LEFT JOIN word_lists wl ON wl.id = b.word_list_id
       WHERE b.is_active = 1
       ORDER BY b.id DESC`
    )
    .all()
  const speakers = db
    .prepare(
      `SELECT s.id, s.code, s.name, s.gender, s.age_group, s.accent_note, s.batch_id,
              s.word_list_id, wl.name AS word_list_name
       FROM speakers s
       LEFT JOIN word_lists wl ON wl.id = s.word_list_id
       WHERE s.is_active = 1
       ORDER BY s.id ASC`
    )
    .all()
  const defaultMilestone = Number(getSetting('milestone_interval', '30')) || 30
  const projectTitle = getSetting('project_title', '方言 Swadesh 200 词方言语料采集')

  res.json({
    projectTitle,
    defaultMilestone,
    skipReasons: SKIP_REASONS,
    batches,
    speakers
  })
})

function summarizeTakes(takes) {
  const recorded = takes.filter((t) => t.status === 'recorded')
  const latest = takes.length ? takes[takes.length - 1] : null
  const latestRecorded = recorded.length ? recorded[recorded.length - 1] : null
  return {
    take_count: takes.length,
    recorded_count: recorded.length,
    status: latestRecorded ? 'recorded' : latest ? latest.status : 'pending',
    latest_client_id: latest ? latest.client_id : null,
    latest_take_no: latest ? latest.take_no : 0,
    latest_skip_reason: latest ? latest.skip_reason : '',
    takes
  }
}

router.get('/words', (req, res) => {
  const batchId = Number(req.query.batchId)
  const speakerId = Number(req.query.speakerId)

  if (!batchId || !speakerId) {
    return res.status(400).json({ error: '请先选定采集批次与录音人' })
  }

  const batch = db
    .prepare('SELECT id, code, name, milestone_interval, word_list_id FROM batches WHERE id = ?')
    .get(batchId)
  const speaker = db
    .prepare('SELECT id, code, name, word_list_id FROM speakers WHERE id = ?')
    .get(speakerId)
  if (!batch || !speaker) {
    return res.status(404).json({ error: '批次或录音人不存在' })
  }

  // 生效词表：录音人单独指定优先，其次跟随批次；都没有则取默认词表
  const defaultList = db.prepare('SELECT id FROM word_lists ORDER BY sort_order ASC, id ASC LIMIT 1').get()
  const effectiveListId = speaker.word_list_id || batch.word_list_id || defaultList?.id || null
  const wordList = effectiveListId
    ? db.prepare('SELECT id, code, name FROM word_lists WHERE id = ?').get(effectiveListId)
    : null

  const words = (
    effectiveListId
      ? db
          .prepare(
            'SELECT id, code, headword, category, hint, example_sentence, sort_order FROM words WHERE is_active = 1 AND list_id = ? ORDER BY sort_order ASC, id ASC'
          )
          .all(effectiveListId)
      : []
  )

  const recs = db
    .prepare(
      `SELECT id, client_id, word_id, item_type, status, take_no, take_type, replaces_client_id, skip_reason, note, duration_ms, audio_rel_path, recorded_at
       FROM recordings
       WHERE batch_id = ? AND speaker_id = ? AND soft_deleted = 0
       ORDER BY take_no ASC, id ASC`
    )
    .all(batchId, speakerId)

  const byWord = new Map()
  for (const r of recs) {
    const itemType = normalizeItemType(r.item_type)
    const key = `${r.word_id}:${itemType}`
    if (!byWord.has(key)) byWord.set(key, [])
    byWord.get(key).push(r)
  }

  const items = words.map((w) => {
    const wordSummary = summarizeTakes(byWord.get(`${w.id}:word`) || [])
    const sentenceSummary = summarizeTakes(byWord.get(`${w.id}:sentence`) || [])
    const hasSentence = Boolean(String(w.example_sentence || '').trim())
    return {
      ...w,
      has_sentence: hasSentence,
      word: wordSummary,
      sentence: sentenceSummary,
      // 兼容旧字段（指向词汇收录）
      take_count: wordSummary.take_count,
      recorded_count: wordSummary.recorded_count,
      status: wordSummary.status,
      latest_client_id: wordSummary.latest_client_id,
      latest_take_no: wordSummary.latest_take_no,
      latest_skip_reason: wordSummary.latest_skip_reason,
      takes: wordSummary.takes
    }
  })

  const sentenceWords = items.filter((i) => i.has_sentence)
  const allDone = items.every(
    (i) => i.word.status !== 'pending' && (!i.has_sentence || i.sentence.status !== 'pending')
  )

  const defaultMilestone = Number(getSetting('milestone_interval', '30')) || 30
  const milestoneInterval = Math.max(5, Number(batch.milestone_interval) || defaultMilestone)

  res.json({
    wordList,
    milestoneInterval,
    items,
    stats: {
      total: items.length,
      completed: items.filter((i) => i.word.status === 'recorded' || i.word.status === 'skipped').length,
      recordedWords: items.filter((i) => i.word.status === 'recorded').length,
      skippedWords: items.filter((i) => i.word.status === 'skipped').length,
      pendingWords: items.filter((i) => i.word.status === 'pending').length,
      totalSentences: sentenceWords.length,
      recordedSentences: sentenceWords.filter((i) => i.sentence.status === 'recorded').length,
      skippedSentences: sentenceWords.filter((i) => i.sentence.status === 'skipped').length,
      pendingSentences: sentenceWords.filter((i) => i.sentence.status === 'pending').length,
      completedAll: allDone
    }
  })
})

router.post('/reconcile', (req, res) => {
  const ids = Array.isArray(req.body?.clientIds) ? req.body.clientIds.filter(Boolean).map(String) : []
  if (!ids.length) {
    return res.json({ committed: [] })
  }
  const placeholders = ids.map(() => '?').join(',')
  const rows = db
    .prepare(`SELECT client_id, id, status, take_no, take_type, item_type FROM recordings WHERE client_id IN (${placeholders})`)
    .all(...ids)
  res.json({ committed: rows })
})

router.post('/upload', upload.single('audio'), (req, res) => {
  const clientId = String(req.body.clientId || '').trim()
  const batchId = Number(req.body.batchId)
  const speakerId = Number(req.body.speakerId)
  const wordId = Number(req.body.wordId)
  const itemType = normalizeItemType(req.body.itemType)
  const takeTypeRaw = String(req.body.takeType || 'primary')
  const takeType = ['primary', 'rerecord', 'variant'].includes(takeTypeRaw) ? takeTypeRaw : 'primary'
  const replacesClientId = req.body.replacesClientId ? String(req.body.replacesClientId).trim() : null
  const note = String(req.body.note || '').trim().slice(0, 300)
  const durationMs = Math.max(0, Number(req.body.durationMs) || 0)
  const deviceId = String(req.body.deviceId || '').trim().slice(0, 80)
  const recordedAt = req.body.recordedAt ? String(req.body.recordedAt) : null

  if (!clientId || !batchId || !speakerId || !wordId) {
    return res.status(400).json({ error: '缺少必要参数（clientId / batchId / speakerId / wordId）' })
  }
  if (!req.file || !req.file.buffer?.length) {
    return res.status(400).json({ error: '未收到音频文件' })
  }

  // Idempotency check
  const existing = db
    .prepare('SELECT id, client_id, status, take_no, take_type, item_type, audio_rel_path, recorded_at FROM recordings WHERE client_id = ?')
    .get(clientId)
  if (existing) {
    return res.json({ ok: true, deduplicated: true, recording: existing })
  }

  const batch = db.prepare('SELECT id, code FROM batches WHERE id = ?').get(batchId)
  const speaker = db.prepare('SELECT id, code, name FROM speakers WHERE id = ?').get(speakerId)
  const word = db.prepare('SELECT id, code, headword, example_sentence FROM words WHERE id = ?').get(wordId)

  if (!batch || !speaker || !word) {
    return res.status(404).json({ error: '批次、录音人或词条不存在' })
  }
  if (itemType === 'sentence' && !String(word.example_sentence || '').trim()) {
    return res.status(400).json({ error: '该词条未配置参考例句，无法收录例句' })
  }

  const maxRow = db
    .prepare('SELECT COALESCE(MAX(take_no), 0) AS max_take FROM recordings WHERE batch_id = ? AND speaker_id = ? AND word_id = ? AND item_type = ?')
    .get(batchId, speakerId, wordId, itemType)
  const takeNo = (Number(maxRow?.max_take) || 0) + 1

  const resolvedTakeType = takeNo === 1 && takeType === 'primary' ? 'primary' : takeType === 'primary' ? 'variant' : takeType
  const ext = extFromMime(req.file.mimetype, req.file.originalname)
  const batchFolder = safeSegment(batch.code)
  const wordFolder = `${safeSegment(word.code)}_${safeSegment(word.headword)}`
  const speakerFolder = `${safeSegment(speaker.code)}_${safeSegment(speaker.name)}`
  const fileName = `${wordFolder}__${speakerFolder}__${itemType}__v${String(takeNo).padStart(2, '0')}_${resolvedTakeType}__${clientId.slice(0, 8)}${ext}`

  const relDir = path.join(batchFolder, wordFolder, speakerFolder)
  const absDir = path.join(AUDIO_DIR, relDir)
  fs.mkdirSync(absDir, { recursive: true })
  const absPath = path.join(absDir, fileName)
  const relPath = path.join(relDir, fileName).replace(/\\/g, '/')

  fs.writeFileSync(absPath, req.file.buffer)

  try {
    const info = db
      .prepare(
        `INSERT INTO recordings (
          client_id, batch_id, speaker_id, word_id, item_type, status, take_no, take_type,
          replaces_client_id, skip_reason, note, audio_rel_path, mime_type,
          file_size, duration_ms, device_id, recorded_at
        ) VALUES (?, ?, ?, ?, ?, 'recorded', ?, ?, ?, '', ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now', 'localtime')))`
      )
      .run(
        clientId,
        batchId,
        speakerId,
        wordId,
        itemType,
        takeNo,
        resolvedTakeType,
        replacesClientId,
        note,
        relPath,
        req.file.mimetype || 'audio/wav',
        req.file.buffer.length,
        durationMs,
        deviceId,
        recordedAt
      )

    const recording = db
      .prepare('SELECT id, client_id, status, take_no, take_type, item_type, audio_rel_path, recorded_at FROM recordings WHERE id = ?')
      .get(Number(info.lastInsertRowid))

    res.json({ ok: true, deduplicated: false, recording })
  } catch (err) {
    // Race-condition duplicate fallback
    const race = db
      .prepare('SELECT id, client_id, status, take_no, take_type, item_type, audio_rel_path, recorded_at FROM recordings WHERE client_id = ?')
      .get(clientId)
    if (race) {
      fs.rmSync(absPath, { force: true })
      return res.json({ ok: true, deduplicated: true, recording: race })
    }
    throw err
  }
})

router.post('/skip', (req, res) => {
  const clientId = String(req.body.clientId || '').trim()
  const batchId = Number(req.body.batchId)
  const speakerId = Number(req.body.speakerId)
  const wordId = Number(req.body.wordId)
  const itemType = normalizeItemType(req.body.itemType)
  const skipReason = String(req.body.skipReason || '其他').trim().slice(0, 100)
  const note = String(req.body.note || '').trim().slice(0, 300)
  const deviceId = String(req.body.deviceId || '').trim().slice(0, 80)
  const recordedAt = req.body.recordedAt ? String(req.body.recordedAt) : null

  if (!clientId || !batchId || !speakerId || !wordId) {
    return res.status(400).json({ error: '缺少必要参数（clientId / batchId / speakerId / wordId）' })
  }

  const word = db.prepare('SELECT id, example_sentence FROM words WHERE id = ?').get(wordId)
  if (!word) {
    return res.status(404).json({ error: '词条不存在' })
  }
  if (itemType === 'sentence' && !String(word.example_sentence || '').trim()) {
    return res.status(400).json({ error: '该词条未配置参考例句，无需跳过例句' })
  }

  const existing = db
    .prepare('SELECT id, client_id, status, take_no, take_type, item_type, skip_reason, recorded_at FROM recordings WHERE client_id = ?')
    .get(clientId)
  if (existing) {
    return res.json({ ok: true, deduplicated: true, recording: existing })
  }

  const maxRow = db
    .prepare('SELECT COALESCE(MAX(take_no), 0) AS max_take FROM recordings WHERE batch_id = ? AND speaker_id = ? AND word_id = ? AND item_type = ?')
    .get(batchId, speakerId, wordId, itemType)
  const takeNo = (Number(maxRow?.max_take) || 0) + 1

  const info = db
    .prepare(
      `INSERT INTO recordings (
        client_id, batch_id, speaker_id, word_id, item_type, status, take_no, take_type,
        skip_reason, note, audio_rel_path, mime_type, file_size, duration_ms,
        device_id, recorded_at
      ) VALUES (?, ?, ?, ?, ?, 'skipped', ?, 'primary', ?, ?, '', '', 0, 0, ?, COALESCE(?, datetime('now', 'localtime')))`
    )
    .run(clientId, batchId, speakerId, wordId, itemType, takeNo, skipReason, note, deviceId, recordedAt)

  const recording = db
    .prepare('SELECT id, client_id, status, take_no, take_type, item_type, skip_reason, recorded_at FROM recordings WHERE id = ?')
    .get(Number(info.lastInsertRowid))

  res.json({ ok: true, deduplicated: false, recording })
})

export default router
