import { getAdminPasscode } from './deviceLock.js'

export async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) }
  const isFormData = options.body instanceof FormData

  if (!isFormData && options.body && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json'
    options = { ...options, body: JSON.stringify(options.body) }
  }

  if (url.startsWith('/api/admin') || url.startsWith('/api/export')) {
    const passcode = getAdminPasscode()
    if (passcode) {
      headers['X-Admin-Passcode'] = passcode
    }
  }

  const res = await fetch(url, { ...options, headers })
  const contentType = res.headers.get('content-type') || ''
  const data = contentType.includes('application/json') ? await res.json() : await res.text()

  if (!res.ok) {
    const msg = typeof data === 'object' && data?.error ? data.error : `请求失败 (${res.status})`
    const err = new Error(msg)
    err.status = res.status
    throw err
  }
  return data
}
