import { deflateRawSync, inflateRawSync } from 'node:zlib'

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function xmlUnescape(str) {
  return String(str ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function colLetter(index) {
  let col = ''
  let n = index
  while (n >= 0) {
    col = String.fromCharCode((n % 26) + 65) + col
    n = Math.floor(n / 26) - 1
  }
  return col
}

function colIndexFromRef(ref) {
  const letters = (ref || '').replace(/[0-9]/g, '').toUpperCase()
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64)
  }
  return Math.max(0, idx - 1)
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function buildZip(files) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8')
    const dataBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8')
    const compressed = deflateRawSync(dataBuf)
    const crc = crc32(dataBuf)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(8, 8)
    localHeader.writeUInt16LE(0, 10)
    localHeader.writeUInt16LE(0, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(dataBuf.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, compressed)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(8, 10)
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(dataBuf.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + compressed.length
  }

  const centralDir = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralDir, eocd])
}

function readZipEntries(buffer) {
  const entries = {}
  let pos = buffer.length - 22
  while (pos >= 0 && buffer.readUInt32LE(pos) !== 0x06054b50) {
    pos--
  }
  if (pos < 0) {
    throw new Error('Invalid XLSX/ZIP archive')
  }
  const totalEntries = buffer.readUInt16LE(pos + 10)
  let cdOffset = buffer.readUInt32LE(pos + 16)

  for (let i = 0; i < totalEntries; i++) {
    if (buffer.readUInt32LE(cdOffset) !== 0x02014b50) break
    const method = buffer.readUInt16LE(cdOffset + 10)
    const compSize = buffer.readUInt32LE(cdOffset + 20)
    const nameLen = buffer.readUInt16LE(cdOffset + 28)
    const extraLen = buffer.readUInt16LE(cdOffset + 30)
    const commentLen = buffer.readUInt16LE(cdOffset + 32)
    const localOffset = buffer.readUInt32LE(cdOffset + 42)
    const name = buffer.toString('utf8', cdOffset + 46, cdOffset + 46 + nameLen)

    const localNameLen = buffer.readUInt16LE(localOffset + 26)
    const localExtraLen = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const slice = buffer.subarray(dataStart, dataStart + compSize)
    const content = method === 0 ? slice : method === 8 ? inflateRawSync(slice) : slice
    entries[name] = content.toString('utf8')

    cdOffset += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

function buildWorksheetXml(rows, grid) {
  const xmlRows = []
  const buildCell = (rIdx, cIdx, val) => {
    const ref = `${colLetter(cIdx)}${rIdx + 1}`
    if (typeof val === 'number' && Number.isFinite(val)) {
      return `<c r="${ref}"><v>${val}</v></c>`
    }
    if (typeof val === 'boolean') {
      return `<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`
    }
    const text = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val)
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`
  }

  if (Array.isArray(grid) && grid.length > 0) {
    for (let ri = 0; ri < grid.length; ri++) {
      const rowArr = Array.isArray(grid[ri]) ? grid[ri] : [grid[ri]]
      const cells = rowArr.map((val, ci) => buildCell(ri, ci, val)).join('')
      xmlRows.push(`<row r="${ri + 1}">${cells}</row>`)
    }
  } else {
    const list = Array.isArray(rows) ? rows : []
    const headers = list.length > 0 ? Object.keys(list[0]) : ['Empty']
    xmlRows.push(`<row r="1">${headers.map((h, ci) => buildCell(0, ci, h)).join('')}</row>`)
    for (let ri = 0; ri < list.length; ri++) {
      const rowObj = list[ri]
      const cells = headers.map((h, ci) => buildCell(ri + 1, ci, rowObj[h])).join('')
      xmlRows.push(`<row r="${ri + 2}">${cells}</row>`)
    }
  }

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlRows.join('')}</sheetData></worksheet>`
  )
}

/**
 * Generates a multi-sheet or partitioned single-sheet Excel (.xlsx) Buffer.
 */
export function sheetsToXlsxBuffer(sheets) {
  const inputSheets = Array.isArray(sheets) && sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [] }]
  const usedNames = new Set()
  const normalized = inputSheets.map((s, idx) => {
    let base = String(s?.name || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, '').trim().slice(0, 31) || `Sheet${idx + 1}`
    let unique = base
    let suffix = 2
    while (usedNames.has(unique.toLowerCase())) {
      const tag = `_${suffix++}`
      unique = `${base.slice(0, 31 - tag.length)}${tag}`
    }
    usedNames.add(unique.toLowerCase())
    return {
      name: unique,
      rows: Array.isArray(s?.rows) ? s.rows : [],
      grid: Array.isArray(s?.grid) ? s.grid : null,
    }
  })

  const overrides = normalized
    .map(
      (_s, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('')

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    overrides +
    `</Types>`

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`

  const sheetsXml = normalized
    .map((s, idx) => `<sheet name="${xmlEscape(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('')

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${sheetsXml}</sheets></workbook>`

  const relsXml = normalized
    .map(
      (_s, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('')

  const workbookRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    relsXml +
    `</Relationships>`

  const zipFiles = [
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    ...normalized.map((s, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: buildWorksheetXml(s.rows, s.grid),
    })),
  ]

  return buildZip(zipFiles)
}

/**
 * Generates an Excel (.xlsx) Buffer from an array of plain objects.
 */
export function rowsToXlsxBuffer(rows, sheetName = 'Sheet1') {
  return sheetsToXlsxBuffer([{ name: sheetName, rows }])
}

/**
 * Parses an XLSX Buffer into { headers: string[], rows: Record<string, string>[] }.
 */
export function parseXlsxBuffer(buffer) {
  const entries = readZipEntries(buffer)
  const sharedStrings = []
  if (entries['xl/sharedStrings.xml']) {
    const ssXml = entries['xl/sharedStrings.xml']
    const siMatches = ssXml.match(/<si>[\s\S]*?<\/si>/g) || []
    for (const si of siMatches) {
      const tMatches = [...si.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      sharedStrings.push(tMatches.map((m) => xmlUnescape(m[1])).join(''))
    }
  }

  const sheetKey =
    entries['xl/worksheets/sheet1.xml']
      ? 'xl/worksheets/sheet1.xml'
      : Object.keys(entries).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
  if (!sheetKey) {
    throw new Error('No worksheet found in XLSX file')
  }

  const sheetXml = entries[sheetKey]
  const rowMatches = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || []
  const matrix = []

  for (const rowXml of rowMatches) {
    const rowArr = []
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g
    let match
    while ((match = cellRegex.exec(rowXml)) !== null) {
      const attrs = match[1]
      const inner = match[2]
      const refMatch = attrs.match(/\br="([^"]+)"/)
      const typeMatch = attrs.match(/\bt="([^"]+)"/)
      const colIdx = refMatch ? colIndexFromRef(refMatch[1]) : rowArr.length
      const cellType = typeMatch ? typeMatch[1] : ''

      let value = ''
      if (cellType === 'inlineStr') {
        const ts = [...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
        value = ts.map((m) => xmlUnescape(m[1])).join('')
      } else {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/)
        if (vMatch) {
          const raw = xmlUnescape(vMatch[1])
          if (cellType === 's') {
            value = sharedStrings[Number(raw)] ?? ''
          } else {
            value = raw
          }
        }
      }
      rowArr[colIdx] = value.trim()
    }
    if (rowArr.some((v) => v !== undefined && v !== '')) {
      matrix.push(rowArr)
    }
  }

  if (matrix.length === 0) return { headers: [], rows: [] }
  const headers = matrix[0].map((h, i) => (h ? String(h).trim() : `Column_${i + 1}`))
  const rows = matrix.slice(1).map((r) => {
    const obj = {}
    headers.forEach((h, i) => {
      obj[h] = r[i] ?? ''
    })
    return obj
  })
  return { headers, rows }
}

/**
 * Parses CSV text into { headers: string[], rows: Record<string, string>[] }.
 */
export function parseCsvText(csvText) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  const text = String(csvText || '').replace(/^\uFEFF/, '')

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field.trim())
      if (row.some((v) => v !== '')) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field.trim())
    if (row.some((v) => v !== '')) rows.push(row)
  }

  if (rows.length === 0) return { headers: [], rows: [] }
  const headers = rows[0].map((h, i) => h || `Column_${i + 1}`)
  const records = rows.slice(1).map((r) => {
    const obj = {}
    headers.forEach((h, i) => {
      obj[h] = r[i] ?? ''
    })
    return obj
  })
  return { headers, rows: records }
}

export function rowsToCsvText(rows) {
  const list = Array.isArray(rows) ? rows : []
  if (list.length === 0) return ''
  const headers = Object.keys(list[0])
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [headers.map(esc).join(','), ...list.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\n')
}
