import fs from 'node:fs'
import path from 'node:path'

export const ROOT_DIR = path.resolve(process.cwd())
export const DATA_DIR = path.join(ROOT_DIR, 'data')
export const AUDIO_DIR = path.join(DATA_DIR, 'audio')
export const SAMPLES_DIR = path.join(DATA_DIR, 'samples')
export const CERTS_DIR = path.join(DATA_DIR, 'certs')
export const DB_PATH = path.join(DATA_DIR, 'swadesh.db')
export const DIST_DIR = path.join(ROOT_DIR, 'dist')

export function ensureDirs() {
  for (const dir of [DATA_DIR, AUDIO_DIR, SAMPLES_DIR, CERTS_DIR]) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

export function safeSegment(input, fallback = 'item') {
  const cleaned = String(input ?? '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 60)
  return cleaned || fallback
}

export function extFromMime(mimeType = '', originalName = '') {
  const mime = mimeType.toLowerCase()
  if (mime.includes('webm')) return '.webm'
  if (mime.includes('ogg')) return '.ogg'
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return '.m4a'
  if (mime.includes('wav')) return '.wav'
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3'
  const ext = path.extname(originalName || '').toLowerCase()
  if (ext && /^\.[a-z0-9]{2,5}$/.test(ext)) return ext
  return '.webm'
}
