import express from 'express'
import { db } from '../db.js'

const router = express.Router()

function parseJsonArray(raw) {
  try {
    const val = JSON.parse(raw || '[]')
    return Array.isArray(val) ? val : []
  } catch {
    return []
  }
}

router.get('/bootstrap', (_req, res) => {
  const topics = db
    .prepare(
      `SELECT id, code, title, stage_label, prompts_json, follow_ups_json, tips, sort_order
       FROM interview_topics
       WHERE is_active = 1
       ORDER BY sort_order ASC, id ASC`
    )
    .all()
    .map((t) => ({
      id: t.id,
      code: t.code,
      title: t.title,
      stage_label: t.stage_label,
      prompts: parseJsonArray(t.prompts_json),
      follow_ups: parseJsonArray(t.follow_ups_json),
      tips: t.tips,
      sort_order: t.sort_order
    }))

  const batches = db
    .prepare('SELECT id, code, name, location FROM batches WHERE is_active = 1 ORDER BY id DESC')
    .all()

  const speakers = db
    .prepare('SELECT id, code, name, age_group, batch_id FROM speakers WHERE is_active = 1 ORDER BY id ASC')
    .all()

  res.json({ topics, batches, speakers })
})

router.get('/notes', (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const speakerId = req.query.speakerId ? Number(req.query.speakerId) : null

  const conditions = []
  const params = []
  if (batchId) {
    conditions.push('n.batch_id = ?')
    params.push(batchId)
  }
  if (speakerId) {
    conditions.push('n.speaker_id = ?')
    params.push(speakerId)
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

  const notes = db
    .prepare(
      `SELECT n.id, n.batch_id, n.speaker_id, n.topic_id, n.content, n.device_id, n.created_at,
              t.title AS topic_title, s.name AS speaker_name
       FROM interview_notes n
       LEFT JOIN interview_topics t ON t.id = n.topic_id
       LEFT JOIN speakers s ON s.id = n.speaker_id
       ${where}
       ORDER BY n.id DESC
       LIMIT 100`
    )
    .all(...params)

  res.json({ notes })
})

router.post('/notes', (req, res) => {
  const content = String(req.body?.content || '').trim().slice(0, 2000)
  const batchId = req.body?.batchId ? Number(req.body.batchId) : null
  const speakerId = req.body?.speakerId ? Number(req.body.speakerId) : null
  const topicId = req.body?.topicId ? Number(req.body.topicId) : null
  const deviceId = String(req.body?.deviceId || '').trim().slice(0, 80)

  if (!content) {
    return res.status(400).json({ error: '笔记内容不能为空' })
  }

  const info = db
    .prepare(
      `INSERT INTO interview_notes (batch_id, speaker_id, topic_id, content, device_id)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(batchId, speakerId, topicId, content, deviceId)

  const note = db.prepare('SELECT * FROM interview_notes WHERE id = ?').get(Number(info.lastInsertRowid))
  res.json({ ok: true, note })
})

export default router
