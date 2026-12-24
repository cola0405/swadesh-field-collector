import express from 'express'
import cors from 'cors'
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import { runMigrations } from './db.js'
import { AUDIO_DIR, DIST_DIR, ensureDirs } from './utils/paths.js'
import { ensureSelfSignedCert, getLanIps } from './utils/cert.js'
import collectRouter from './routes/collect.js'
import interviewRouter from './routes/interview.js'
import adminRouter from './routes/admin.js'
import exportRouter from './routes/export.js'

ensureDirs()
runMigrations()

const app = express()
app.use(cors())
app.use(express.json({ limit: '5mb' }))

// API routes (isolated by role)
app.use('/api/collect', collectRouter)
app.use('/api/interview', interviewRouter)
app.use('/api/admin', adminRouter)
app.use('/api/export', exportRouter)

// Serve stored audio for playback preview in admin/collect
app.use('/media', express.static(AUDIO_DIR, { fallthrough: false }))

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() })
})

// Serve built Vue SPA if dist/ exists
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/media')) {
      return next()
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'))
  })
} else {
  app.get('/', (_req, res) => {
    res.send('Frontend not built yet. Run `npm run build` or use `npm run dev:client` during development.')
  })
}

// Error handler
app.use((err, _req, res, _next) => {
  console.error('[server error]', err)
  res.status(500).json({ error: err.message || '服务器内部错误' })
})

const PORT = Number(process.env.PORT) || 3456
const USE_HTTPS = process.argv.includes('--https') || process.env.USE_HTTPS === '1'
const HOST = '0.0.0.0'

function printBanner(protocol) {
  const ips = getLanIps()
  console.log('\n======================================================')
  console.log('  方言 Swadesh 200 词方言语料采集服务端已启动')
  console.log('======================================================')
  console.log(`  本机访问 (${protocol.toUpperCase()}):`)
  console.log(`    管理后台: ${protocol}://localhost:${PORT}/admin`)
  console.log(`    采集端:   ${protocol}://localhost:${PORT}/collect`)
  console.log(`    提示端:   ${protocol}://localhost:${PORT}/interview`)
  if (ips.length) {
    console.log('\n  局域网手机/平板访问:')
    for (const ip of ips) {
      console.log(`    ${protocol}://${ip}:${PORT}/collect`)
      console.log(`    ${protocol}://${ip}:${PORT}/interview`)
    }
  }
  if (protocol === 'http') {
    console.log('\n  [提示] 手机浏览器在非 localhost 的 HTTP 地址下可能禁用麦克风。')
    console.log('         方言语料采集建议使用: npm run start:https')
  } else {
    console.log('\n  [提示] 当前使用本地自签名 HTTPS 证书，手机首次访问请点击“高级 -> 继续前往”。')
  }
  console.log('  [默认管理口令] 2026（可在后台设置中修改）')
  console.log('======================================================\n')
}

if (USE_HTTPS) {
  const { key, cert } = ensureSelfSignedCert()
  https.createServer({ key, cert }, app).listen(PORT, HOST, () => {
    printBanner('https')
  })
} else {
  http.createServer(app).listen(PORT, HOST, () => {
    printBanner('http')
  })
}
