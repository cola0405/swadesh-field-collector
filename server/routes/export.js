import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import archiver from 'archiver'
import { db } from '../db.js'
import { AUDIO_DIR, safeSegment } from '../utils/paths.js'
import { UTF8_BOM, toCsvLine } from '../utils/csv.js'
import { requireAdmin } from './admin.js'

const router = express.Router()

router.get('/bundle', requireAdmin, (req, res) => {
  const batchId = req.query.batchId ? Number(req.query.batchId) : null
  const includeNotes = req.query.includeNotes !== '0'

  const batchRow = batchId ? db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId) : null
  const tag = batchRow ? safeSegment(batchRow.code) : 'all_batches'
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const zipName = `swadesh_export_${tag}_${stamp}.zip`

  res.setHeader('Content-Type', 'application/zip')
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(zipName)}`)
  res.setHeader('Cache-Control', 'no-store')

  const archive = archiver('zip', { zlib: { level: 6 } })

  archive.on('warning', (err) => {
    if (err.code !== 'ENOENT') {
      console.warn('[export warning]', err)
    }
  })
  archive.on('error', (err) => {
    console.error('[export error]', err)
    if (!res.headersSent) {
      res.status(500).json({ error: '导出压缩包失败' })
    } else {
      res.end()
    }
  })

  // Stream ZIP directly to HTTP response to avoid memory spikes
  archive.pipe(res)

  const whereBatch = batchId ? 'AND r.batch_id = ?' : ''
  const rows = db
    .prepare(
      `SELECT r.*,
              b.code AS batch_code, b.name AS batch_name, b.location AS batch_location,
              s.code AS speaker_code, s.name AS speaker_name, s.age_group AS speaker_age_group,
              w.code AS word_code, w.headword AS word_headword, w.category AS word_category,
              wl.name AS word_list_name
       FROM recordings r
       JOIN batches b ON b.id = r.batch_id
       JOIN speakers s ON s.id = r.speaker_id
       JOIN words w ON w.id = r.word_id
       LEFT JOIN word_lists wl ON wl.id = w.list_id
       WHERE r.soft_deleted = 0 ${whereBatch}
       ORDER BY b.code ASC, w.sort_order ASC, w.code ASC, s.code ASC,
                CASE WHEN r.item_type = 'word' THEN 0 ELSE 1 END ASC, r.take_no ASC`
    )
    .all(...(batchId ? [batchId] : []))

  // Build CSV manifest (UTF-8 BOM for Excel)
  const headers = [
    '批次编号',
    '批次名称',
    '词表',
    '词目编号',
    '词目',
    '收录类型',
    '分类',
    '发音人编号',
    '发音人姓名',
    '年龄段',
    '状态',
    '份次',
    '份次类型',
    '替代的前次ID',
    '跳过原因',
    '备注',
    '时长(ms)',
    '设备标识',
    '采集时间',
    '压缩包内相对路径'
  ]

  let csvContent = UTF8_BOM + toCsvLine(headers)

  const takeTypeLabel = {
    primary: '首次收录(primary)',
    rerecord: '同人重录(rerecord)',
    variant: '变体对照(variant)'
  }

  const itemTypeLabel = {
    word: '词汇',
    sentence: '例句'
  }

  for (const row of rows) {
    let zipAudioPath = ''
    if (row.status === 'recorded' && row.audio_rel_path) {
      const absPath = path.join(AUDIO_DIR, row.audio_rel_path)
      if (fs.existsSync(absPath)) {
        const ext = path.extname(row.audio_rel_path) || '.wav'
        const bDir = safeSegment(row.batch_code)
        const wDir = `${safeSegment(row.word_code)}_${safeSegment(row.word_headword)}`
        const sDir = `${safeSegment(row.speaker_code)}_${safeSegment(row.speaker_name)}`
        const itemType = row.item_type === 'sentence' ? 'sentence' : 'word'
        const fileName = `${wDir}__${sDir}__${itemType}__v${String(row.take_no).padStart(2, '0')}_${row.take_type}${ext}`
        zipAudioPath = `audio/${bDir}/${wDir}/${sDir}/${fileName}`
        archive.file(absPath, { name: zipAudioPath })
      }
    }

    csvContent += toCsvLine([
      row.batch_code,
      row.batch_name,
      row.word_list_name || '',
      row.word_code,
      row.word_headword,
      itemTypeLabel[row.item_type] || itemTypeLabel.word,
      row.word_category,
      row.speaker_code,
      row.speaker_name,
      row.speaker_age_group,
      row.status === 'recorded' ? '已录音' : '已跳过',
      row.take_no,
      takeTypeLabel[row.take_type] || row.take_type,
      row.replaces_client_id || '',
      row.skip_reason || '',
      row.note || '',
      row.duration_ms || 0,
      row.device_id || '',
      row.recorded_at || '',
      zipAudioPath
    ])
  }

  archive.append(csvContent, { name: 'manifest.csv' })

  if (includeNotes) {
    const noteWhere = batchId ? 'WHERE n.batch_id = ?' : ''
    const notes = db
      .prepare(
        `SELECT n.*, b.name AS batch_name, s.name AS speaker_name, t.title AS topic_title
         FROM interview_notes n
         LEFT JOIN batches b ON b.id = n.batch_id
         LEFT JOIN speakers s ON s.id = n.speaker_id
         LEFT JOIN interview_topics t ON t.id = n.topic_id
         ${noteWhere}
         ORDER BY n.id ASC`
      )
      .all(...(batchId ? [batchId] : []))

    let md = `# 采访笔记摘要\n\n`
    md += `- 导出时间：${new Date().toLocaleString('zh-CN')}\n`
    md += `- 范围：${batchRow ? `${batchRow.name} (${batchRow.code})` : '全部批次'}\n`
    md += `- 有效音轨/跳过条目数：${rows.length}（已自动排除回收站软删除条目）\n`
    md += `- 音频格式：原生 WAV（PCM 16bit 单声道）\n`
    md += `- 采访笔记数：${notes.length}\n\n---\n\n`

    if (!notes.length) {
      md += `（本次导出范围内暂无采访笔记）\n`
    } else {
      notes.forEach((n, idx) => {
        md += `### ${idx + 1}. ${n.topic_title || '自由记录'}\n`
        md += `- 发音人：${n.speaker_name || '未绑定'}　|　批次：${n.batch_name || '未绑定'}　|　时间：${n.created_at}\n\n`
        md += `${n.content}\n\n`
      })
    }

    archive.append(md, { name: 'interview_notes.md' })
  }

  archive.finalize()
})

export default router
