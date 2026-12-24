import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import multer from 'multer'
import { db, getSetting } from '../db.js'
import { AUDIO_DIR, safeSegment, extFromMime } from '../utils/paths.js'

const router = express.Router()

const SKIP_REASONS = ['年轻人不会说', '无对应说法', '发音不确定', '其他']

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024 // 25MB per single word take
  }
})

router.get('/bootstrap', (_req, res) => {
  const batches = db
    .prepare('SELECT id, code, name, location, dialect_label, milestone_interval FROM batches WHERE is_active = 1 ORDER BY id DESC')
    .all()
  const speakers = db
    .prepare('SELECT id, code, name, gender, age_group, accent_note, batch_id FROM speakers WHERE is_active = 1 ORDER BY id ASC')
    .all()
  const defaultMilestone = Number(getSetting('milestone_interval', '30')) || 30
  const projectTitle = getSetting('project_title', '方言 Swadesh 200 词田野采集')

  res.json({
    projectTitle,
    defaultMilestone,
    skipReasons: SKIP_REASONS,
    batches,
    speakers
  })
})

router.get('/words', (req, res) => {
  const batchId = Number(req.query.batchId)
  const speakerId = Number(req.query.speakerId)

  if (!batchId || !speakerId) {
    return res.status(400).json({ error: '请先选定采集批次与录音人' })
  }

  const words = db
    .prepare('SELECT id, code, headword, category, hint, example_sentence, sort_order FROM words WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all()

  const recs = db
    .prepare(
      `SELECT id, client_id, word_id, status, take_no, take_type, replaces_client_id, skip_reason, note, duration_ms, audio_rel_path, recorded_at
       FROM recordings
       WHERE batch_id = ? AND speaker_id = ? AND soft_deleted = 0
       ORDER BY take_no ASC, id ASC`
    )
    .all(batchId, speakerId)

  const byWord = new Map()
  for (const r of recs) {
    if (!byWord.has(r.word_id)) byWord.set(r.word_id, [])
    byWord.get(r.word_id).push(r)
  }

  const items = words.map((w) => {
    const takes = byWord.get(w.id) || []
    const recordedTakes = takes.filter((t) => t.status === 'recorded')
    const latest = takes.length ? takes[takes.length - 1] : null
    const latestRecorded = recordedTakes.length ? recordedTakes[recordedTakes.length - 1] : null
    return {
      ...w,
      take_count: takes.length,
      recorded_count: recordedTakes.length,
      status: latestRecorded ? 'recorded' : latest ? latest.status : 'pending',
      latest_client_id: latest ? latest.client_id : null,
      latest_take_no: latest ? latest.take_no : 0,
      latest_skip_reason: latest ? latest.skip_reason : '',
      takes
    }
  })

  const completedCount = items.filter((i) => i.status === 'recorded' || i.status === 'skipped').length
  const recordedWordsCount = items.filter((i) => i.status === 'recorded').length

  res.json({
    items,
    stats: {
      total: items.length,
      completed: completedCount,
      recordedWords: recordedWordsCount,
      skippedWords: items.filter((i) => i.status === 'skipped').length,
      pendingWords: items.filter((i) => i.status === 'pending').length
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
    .prepare(`SELECT client_id, id, status, take_no, take_type FROM recordings WHERE client_id IN (${placeholders})`)
    .all(...ids)
  res.json({ committed: rows })
})

router.post('/upload', upload.single('audio'), (req, res) => {
  const clientId = String(req.body.clientId || '').trim()
  const batchId = Number(req.body.batchId)
  const speakerId = Number(req.body.speakerId)
  const wordId = Number(req.body.wordId)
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
    .prepare('SELECT id, client_id, status, take_no, take_type, audio_rel_path, recorded_at FROM recordings WHERE client_id = ?')
    .get(clientId)
  if (existing) {
    return res.json({ ok: true, deduplicated: true, recording: existing })
  }

  const batch = db.prepare('SELECT id, code FROM batches WHERE id = ?').get(batchId)
  const speaker = db.prepare('SELECT id, code FROM speakers WHERE id = ?').get(speakerId)
  const word = db.prepare('SELECT id, code, headword FROM words WHERE id = ?').get(wordId)

  if (!batch || !speaker || !word) {
    return res.status(404).json({ error: '批次、录音人或词条不存在' })
  }

  const maxRow = db
    .prepare('SELECT COALESCE(MAX(take_no), 0) AS max_take FROM recordings WHERE batch_id = ? AND speaker_id = ? AND word_id = ?')
    .get(batchId, speakerId, wordId)
  const takeNo = (Number(maxRow?.max_take) || 0) + 1

  const resolvedTakeType = takeNo === 1 && takeType === 'primary' ? 'primary' : takeType === 'primary' ? 'variant' : takeType
  const ext = extFromMime(req.file.mimetype, req.file.originalname)
  const batchFolder = safeSegment(batch.code)
  const wordFolder = `${safeSegment(word.code)}_${safeSegment(word.headword)}`
  const speakerFolder = safeSegment(speaker.code)
  const fileName = `${wordFolder}__${speakerFolder}__v${String(takeNo).padStart(2, '0')}_${resolvedTakeType}__${clientId.slice(0, 8)}${ext}`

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
          client_id, batch_id, speaker_id, word_id, status, take_no, take_type,
          replaces_client_id, skip_reason, note, audio_rel_path, mime_type,
          file_size, duration_ms, device_id, recorded_at
        ) VALUES (?, ?, ?, ?, 'recorded', ?, ?, ?, '', ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now', 'localtime')))`
      )
      .run(
        clientId,
        batchId,
        speakerId,
        wordId,
        takeNo,
        resolvedTakeType,
        replacesClientId,
        note,
        relPath,
        req.file.mimetype || 'audio/webm',
        req.file.buffer.length,
        durationMs,
        deviceId,
        recordedAt
      )

    const recording = db
      .prepare('SELECT id, client_id, status, take_no, take_type, audio_rel_path, recorded_at FROM recordings WHERE id = ?')
      .get(Number(info.lastInsertRowid))

    res.json({ ok: true, deduplicated: false, recording })
  } catch (err) {
    // Race-condition duplicate fallback
    const race = db
      .prepare('SELECT id, client_id, status, take_no, take_type, audio_rel_path, recorded_at FROM recordings WHERE client_id = ?')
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
  const skipReason = String(req.body.skipReason || '其他').trim().slice(0, 100)
  const note = String(req.body.note || '').trim().slice(0, 300)
  const deviceId = String(req.body.deviceId || '').trim().slice(0, 80)
  const recordedAt = req.body.recordedAt ? String(req.body.recordedAt) : null

  if (!clientId || !batchId || !speakerId || !wordId) {
    return res.status(400).json({ error: '缺少必要参数（clientId / batchId / speakerId / wordId）' })
  }

  const existing = db
    .prepare('SELECT id, client_id, status, take_no, take_type, skip_reason, recorded_at FROM recordings WHERE client_id = ?')
    .get(clientId)
  if (existing) {
    return res.json({ ok: true, deduplicated: true, recording: existing })
  }

  const maxRow = db
    .prepare('SELECT COALESCE(MAX(take_no), 0) AS max_take FROM recordings WHERE batch_id = ? AND speaker_id = ? AND word_id = ?')
    .get(batchId, speakerId, wordId)
  const takeNo = (Number(maxRow?.max_take) || 0) + 1

  const info = db
    .prepare(
      `INSERT INTO recordings (
        client_id, batch_id, speaker_id, word_id, status, take_no, take_type,
        skip_reason, note, audio_rel_path, mime_type, file_size, duration_ms,
        device_id, recorded_at
      ) VALUES (?, ?, ?, ?, 'skipped', ?, 'primary', ?, ?, '', '', 0, 0, ?, COALESCE(?, datetime('now', 'localtime')))`
    )
    .run(clientId, batchId, speakerId, wordId, takeNo, skipReason, note, deviceId, recordedAt)

  const recording = db
    .prepare('SELECT id, client_id, status, take_no, take_type, skip_reason, recorded_at FROM recordings WHERE id = ?')
    .get(Number(info.lastInsertRowid))

  res.json({ ok: true, deduplicated: false, recording })
})

export default router
