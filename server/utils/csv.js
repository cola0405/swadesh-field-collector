export function escapeCsvCell(value) {
  const str = String(value ?? '')
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function toCsvLine(row) {
  return row.map(escapeCsvCell).join(',') + '\r\n'
}

export const UTF8_BOM = '\uFEFF'
