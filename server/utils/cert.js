import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import selfsigned from 'selfsigned'
import { CERTS_DIR, ensureDirs } from './paths.js'

export function getLanIps() {
  const interfaces = os.networkInterfaces()
  const ips = []
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address)
      }
    }
  }
  return ips
}

export function ensureSelfSignedCert() {
  ensureDirs()
  const keyPath = path.join(CERTS_DIR, 'lan-key.pem')
  const certPath = path.join(CERTS_DIR, 'lan-cert.pem')

  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
      generated: false,
      keyPath,
      certPath
    }
  }

  const ips = getLanIps()
  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
    ...ips.map((ip) => ({ type: 7, ip }))
  ]

  const attrs = [{ name: 'commonName', value: 'Swadesh Field Collector LAN' }]
  const pems = selfsigned.generate(attrs, {
    days: 365,
    keySize: 2048,
    extensions: [
      {
        name: 'subjectAltName',
        altNames
      }
    ]
  })

  fs.writeFileSync(keyPath, pems.private, 'utf8')
  fs.writeFileSync(certPath, pems.cert, 'utf8')

  return {
    key: pems.private,
    cert: pems.cert,
    generated: true,
    keyPath,
    certPath
  }
}
