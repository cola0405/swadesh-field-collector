const ROLE_KEY = 'swadesh_device_role'
const DEVICE_ID_KEY = 'swadesh_device_id'
const ADMIN_PASSCODE_KEY = 'swadesh_admin_passcode'

export function getDeviceId() {
  let id = localStorage.getItem(DEVICE_ID_KEY)
  if (!id) {
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase()
    id = `DEV-${rand}`
    localStorage.setItem(DEVICE_ID_KEY, id)
  }
  return id
}

export function getLockedRole() {
  const role = localStorage.getItem(ROLE_KEY)
  if (role === 'collect' || role === 'interview' || role === 'admin') {
    return role
  }
  return null
}

export function setLockedRole(role) {
  if (role === 'collect' || role === 'interview' || role === 'admin') {
    localStorage.setItem(ROLE_KEY, role)
  }
}

export function clearLockedRole() {
  localStorage.removeItem(ROLE_KEY)
}

export function getAdminPasscode() {
  return sessionStorage.getItem(ADMIN_PASSCODE_KEY) || ''
}

export function setAdminPasscode(code) {
  sessionStorage.setItem(ADMIN_PASSCODE_KEY, String(code || '').trim())
}

export function clearAdminPasscode() {
  sessionStorage.removeItem(ADMIN_PASSCODE_KEY)
}

export function generateClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'cid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}
