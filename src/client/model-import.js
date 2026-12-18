/**
 * Model import helpers for Live2D Mate.
 *
 * The browser receives a Cubism 3/4 model either as a folder selection
 * (`FileList` / `File[]` with `webkitRelativePath`) or as a ZIP archive. This
 * module extracts the files, finds the `.model3.json` settings file, and
 * rewrites the whole model into a small, self-contained set of files whose
 * paths are relative to the model root and made only of `[A-Za-z0-9._-]`.
 *
 * Why the normalization is needed:
 * - pixi-live2d-display 0.4.0's `FileLoader` resolves settings references with
 *   `url.resolve()` and matches them against `encodeURI(file.webkitRelativePath)`.
 *   Spaces, CJK characters, `#`, `%` etc. in original paths can therefore make
 *   `validateFiles()` look for a path that does not match the uploaded file.
 * - The Live2D settings file itself references the original relative paths, so
 *   every file reference in `model3.json` must be rewritten to match the safe
 *   output paths.
 *
 * Output paths are relative to the model root and can be used directly as
 * `webkitRelativePath`. The settings file is placed at the model root so that
 * `url.resolve(settingsPath, relativeRef)` collapses to the referenced file.
 *
 * The module is environment-agnostic: it runs in the browser and in Node 26
 * (which provides `Blob`, `File`, `TextEncoder` and friends). ZIP extraction
 * uses `fflate`.
 */

import { unzipSync } from 'fflate'

/** Default maximum uncompressed ZIP size (80 MB). */
export const DEFAULT_MAX_BYTES = 80 * 1024 * 1024

/**
 * Error codes surfaced to the UI. Every user-facing failure thrown by this
 * module is an `Error` with one of these values on `error.code`; `message` is
 * a readable Chinese detail string (usually including file names).
 */
export const ERROR_CODES = Object.freeze({
  EMPTY_INPUT: 'EMPTY_INPUT',
  UNSUPPORTED_INPUT: 'UNSUPPORTED_INPUT',
  MODEL_NOT_FOUND: 'MODEL_NOT_FOUND',
  CUBISM2_UNSUPPORTED: 'CUBISM2_UNSUPPORTED',
  INVALID_MODEL3: 'INVALID_MODEL3',
  MISSING_REQUIRED: 'MISSING_REQUIRED',
  ZIP_TOO_LARGE: 'ZIP_TOO_LARGE',
})

const MODEL3_SUFFIX = '.model3.json'
const MODEL2_SUFFIX = '.model.json'

// Junk entries commonly produced by macOS/Windows archivers and file browsers.
const JUNK_BASENAMES = new Set(['.ds_store', 'thumbs.db'])
// Compound extensions worth preserving as a unit when sanitizing and when
// inserting collision suffixes (e.g. `idle-2.motion3.json`).
const COMPOUND_EXTENSIONS = [
  MODEL3_SUFFIX,
  '.motion3.json',
  '.physics3.json',
  '.pose3.json',
  '.exp3.json',
  '.cdi3.json',
  '.userdata3.json',
  MODEL2_SUFFIX,
]

const MIME_TYPES = Object.freeze({
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.moc3': 'application/octet-stream',
  '.txt': 'text/plain',
})

/**
 * Create a user-facing error carrying one of {@link ERROR_CODES}.
 *
 * @param {string} code
 * @param {string} message Chinese, human-readable detail.
 * @param {unknown} [cause]
 */
function importError(code, message, cause) {
  const error = new Error(message)
  error.name = 'ModelImportError'
  error.code = code
  if (cause !== undefined) error.cause = cause
  return error
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isBlobLike(value) {
  if (value === null || typeof value !== 'object') return false
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true
  return (
    typeof value.arrayBuffer === 'function' ||
    typeof value.text === 'function' ||
    typeof value.stream === 'function'
  )
}

function baseName(path) {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? path : path.slice(slash + 1)
}

function dirName(path) {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

function countSlashes(path) {
  let count = 0
  for (let index = 0; index < path.length; index += 1) {
    if (path[index] === '/') count += 1
  }
  return count
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function stripSuffixCI(name, suffix) {
  if (name.length < suffix.length) return null
  return name.slice(-suffix.length).toLowerCase() === suffix ? name.slice(0, -suffix.length) : null
}

function stripModel3Suffix(name) {
  return stripSuffixCI(name, MODEL3_SUFFIX)
}

function isModel3SettingsPath(path) {
  return path.toLowerCase().endsWith(MODEL3_SUFFIX)
}

function isModel2SettingsPath(path) {
  const lower = path.toLowerCase()
  return lower.endsWith(MODEL2_SUFFIX) && !lower.endsWith(MODEL3_SUFFIX)
}

/**
 * Strip archive/model extensions from a display name candidate. Only known
 * suffixes are removed so names such as "Mark 1.0" survive intact.
 */
function stripDisplayExtensions(raw) {
  let name = String(raw ?? '').trim()
  const suffixes = [MODEL3_SUFFIX, MODEL2_SUFFIX, '.zip']
  let changed = true
  while (changed) {
    changed = false
    for (const suffix of suffixes) {
      if (name.length > suffix.length && name.toLowerCase().endsWith(suffix)) {
        name = name.slice(0, -suffix.length).trim()
        changed = true
      }
    }
  }
  return name
}

function sanitizeDisplayName(raw) {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
  return cleaned || 'model'
}

function deriveModelName(fallbackName, candidatePath, rootDir) {
  const fromFallback = stripDisplayExtensions(typeof fallbackName === 'string' ? fallbackName : '')
  if (fromFallback !== '') return sanitizeDisplayName(fromFallback)
  if (rootDir) {
    const rootBase = baseName(rootDir).trim()
    if (rootBase !== '') return sanitizeDisplayName(rootBase)
  }
  const base = baseName(candidatePath)
  const stem = stripModel3Suffix(base)
  return sanitizeDisplayName((stem === null ? base : stem).trim() || 'model')
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return String(bytes)
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024)
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    const kb = bytes / 1024
    return `${Number.isInteger(kb) ? kb : kb.toFixed(1)} KB`
  }
  return `${bytes} 字节`
}

/**
 * Map a file path to a MIME type used for the created `Blob`s.
 *
 * @param {string} path
 * @returns {string}
 */
export function mimeForPath(path) {
  const raw = typeof path === 'string' ? path : ''
  const clean = raw.split(/[?#]/, 1)[0].toLowerCase()
  const base = baseName(clean)
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return 'application/octet-stream'
  return MIME_TYPES[base.slice(dot)] ?? 'application/octet-stream'
}

/**
 * Clean a raw entry path (from `webkitRelativePath`, a file name or a ZIP
 * entry) into a root-relative POSIX path without `.`/`..` segments, or return
 * `null` when it is unsafe, a directory marker, or a known junk file.
 *
 * Rejected: absolute paths, Windows drive paths, URL schemes, backslash/
 * traversal escapes, control characters, `__MACOSX`, `.DS_Store`, `Thumbs.db`,
 * and AppleDouble `._*` resource-fork files.
 * Backslashes are normalized to `/`; `./` and duplicate slashes are dropped.
 *
 * @param {string} rawPath
 * @returns {string | null}
 */
export function cleanEntryPath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) return null
  if (/[\u0000-\u001f\u007f]/.test(rawPath)) return null
  const path = rawPath.replace(/\\/g, '/')
  if (path.endsWith('/')) return null // directory entry / folder marker
  if (path.startsWith('/')) return null // absolute or UNC path
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) return null // URL scheme or Windows drive
  const segments = []
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') return null
    segments.push(segment)
  }
  if (segments.length === 0) return null
  const lower = segments.map(segment => segment.toLowerCase())
  if (lower.includes('__macosx')) return null
  const base = lower[lower.length - 1]
  if (JUNK_BASENAMES.has(base)) return null
  if (base.startsWith('._')) return null // macOS AppleDouble resource fork
  return segments.join('/')
}

/**
 * Split a file name into a stem and a (possibly compound) extension.
 * Returns `{ stem, ext }` where `ext` includes the leading dot or is `''`.
 */
function splitNameExtension(name) {
  const lower = name.toLowerCase()
  for (const suffix of COMPOUND_EXTENSIONS) {
    if (lower.endsWith(suffix) && name.length > suffix.length) {
      return { stem: name.slice(0, -suffix.length), ext: name.slice(-suffix.length) }
    }
  }
  const dot = name.lastIndexOf('.')
  if (dot > 0 && dot < name.length - 1) {
    const ext = name.slice(dot)
    if (/^\.[A-Za-z0-9]+$/.test(ext)) return { stem: name.slice(0, dot), ext }
  }
  return { stem: name, ext: '' }
}

/**
 * Turn an arbitrary path segment into a safe ASCII `[A-Za-z0-9._-]` segment,
 * preserving a trailing extension when possible.
 *
 * Spaces, CJK characters and other unsafe bytes become `_` (runs collapsed);
 * accented Latin letters are decomposed to ASCII where possible. If nothing
 * meaningful remains, `fallback` is used.
 *
 * @param {string} segment
 * @param {string} [fallback]
 * @returns {string}
 */
export function sanitizePathSegment(segment, fallback = 'file') {
  const value = typeof segment === 'string' ? segment : ''
  if (value === '') return fallback
  const { stem, ext } = splitNameExtension(value)
  let safeStem = stem
  try {
    safeStem = safeStem.normalize('NFKD')
  } catch {
    // String.prototype.normalize is available in all supported runtimes; keep
    // going with the raw stem if a caller passes a weird string-like value.
  }
  safeStem = safeStem.replace(/[\u0300-\u036f]/g, '')
  safeStem = safeStem.replace(/[^A-Za-z0-9._-]+/g, '_')
  safeStem = safeStem.replace(/_+/g, '_')
  safeStem = safeStem.replace(/\.{2,}/g, '.')
  safeStem = safeStem.replace(/^[._-]+/, '').replace(/[._-]+$/, '')
  if (safeStem === '' || !/[A-Za-z0-9]/.test(safeStem)) safeStem = fallback
  const safeExt = ext !== '' && /^\.[A-Za-z0-9.]+$/.test(ext) ? ext : ''
  return `${safeStem}${safeExt}`
}

function appendSegmentSuffix(name, suffix) {
  const { stem, ext } = splitNameExtension(name)
  return `${stem}-${suffix}${ext}`
}

async function readBlobText(blob) {
  if (blob && typeof blob.text === 'function') return blob.text()
  if (blob && typeof blob.arrayBuffer === 'function') {
    return new TextDecoder('utf-8').decode(await blob.arrayBuffer())
  }
  if (typeof FileReader !== 'undefined') {
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'))
      reader.readAsText(blob, 'utf-8')
    })
  }
  throw new Error('文件内容无法读取')
}

async function blobForOutput(sourceBlob, mime) {
  if (typeof Blob !== 'undefined' && sourceBlob instanceof Blob) {
    return new Blob([sourceBlob], { type: mime })
  }
  if (sourceBlob && typeof sourceBlob.arrayBuffer === 'function') {
    return new Blob([await sourceBlob.arrayBuffer()], { type: mime })
  }
  if (sourceBlob && typeof sourceBlob.text === 'function') {
    return new Blob([await sourceBlob.text()], { type: mime })
  }
  throw new Error('文件内容无法读取')
}

function deriveNameHint(entries) {
  if (!entries || entries.length === 0) return ''
  const firstPath = entries[0].path
  if (firstPath.includes('/')) return firstPath.split('/')[0]
  const settings =
    entries.find(entry => isModel3SettingsPath(entry.path)) ??
    entries.find(entry => isModel2SettingsPath(entry.path))
  if (settings) {
    const dir = dirName(settings.path)
    if (dir) return baseName(dir)
    const base = baseName(settings.path)
    const stem = stripModel3Suffix(base) ?? stripSuffixCI(base, MODEL2_SUFFIX) ?? base
    return stem.trim() || 'model'
  }
  const base = baseName(firstPath)
  return stripDisplayExtensions(base) || base
}

function nameHintFromZipName(zipName) {
  if (typeof zipName !== 'string') return ''
  const normalized = zipName.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (normalized === '') return ''
  const base = baseName(normalized)
  if (base === '') return ''
  return stripDisplayExtensions(base) || base
}

function isDirectoryEntry(file) {
  if (!file || typeof file.name !== 'string') return false
  if (file.name.endsWith('/') || file.name.endsWith('\\')) return true
  const attrs = Number(file.attrs) || 0
  if (((attrs >>> 16) & 0o170000) === 0o040000) return true // Unix directory mode
  return (attrs & 0x10) !== 0 // DOS directory attribute
}

/**
 * Build import entries from a folder selection.
 *
 * Accepts a `FileList` or a plain `File[]` (the UI snapshots the list with
 * `Array.from`). Each entry's path comes from `webkitRelativePath` when
 * present, otherwise from `file.name`. Junk files and unsafe paths are
 * ignored. The returned `entries` are suitable for
 * {@link normalizeModelEntries}.
 *
 * @param {FileList | ArrayLike<File> | File[]} fileList
 * @returns {Promise<{ entries: Array<{ path: string, blob: Blob, name: string }>, nameHint: string }>}
 */
export async function entriesFromFileList(fileList) {
  let items
  if (Array.isArray(fileList)) {
    items = fileList
  } else if (
    fileList !== null &&
    fileList !== undefined &&
    typeof fileList === 'object' &&
    typeof fileList !== 'string' &&
    typeof fileList[Symbol.iterator] === 'function'
  ) {
    items = Array.from(fileList)
  } else if (
    fileList !== null &&
    fileList !== undefined &&
    typeof fileList === 'object' &&
    typeof fileList !== 'string' &&
    typeof fileList.length === 'number'
  ) {
    items = Array.from(fileList)
  } else {
    throw importError(ERROR_CODES.UNSUPPORTED_INPUT, '不支持的输入：请传入文件列表（FileList 或 File 数组）。')
  }
  if (items.length === 0) {
    throw importError(ERROR_CODES.EMPTY_INPUT, '未选择任何文件，请选择 Live2D 模型文件夹或 ZIP 压缩包。')
  }
  const entryMap = new Map()
  for (const item of items) {
    if (item === null || typeof item !== 'object') {
      throw importError(ERROR_CODES.UNSUPPORTED_INPUT, '文件列表中存在无效的文件条目。')
    }
    const relative = typeof item.webkitRelativePath === 'string' && item.webkitRelativePath.trim() !== ''
      ? item.webkitRelativePath
      : ''
    const fileName = typeof item.name === 'string' ? item.name : ''
    const cleaned = cleanEntryPath(relative !== '' ? relative : fileName)
    if (cleaned === null) continue
    if (!isBlobLike(item)) {
      throw importError(ERROR_CODES.UNSUPPORTED_INPUT, `文件“${cleaned}”不是可读取的文件对象。`)
    }
    entryMap.set(cleaned, {
      path: cleaned,
      blob: item,
      name: fileName !== '' ? fileName : baseName(cleaned),
    })
  }
  const entries = [...entryMap.values()]
  if (entries.length === 0) {
    throw importError(ERROR_CODES.EMPTY_INPUT, '没有可用的模型文件（已忽略系统垃圾文件或非法路径）。')
  }
  return { entries, nameHint: deriveNameHint(entries) }
}

/**
 * Extract a ZIP archive into import entries.
 *
 * Directory entries, `__MACOSX`, `.DS_Store`, `Thumbs.db`, and unsafe paths
 * (absolute/traversal/URL/drive paths) are skipped before decompression. The
 * total uncompressed size is limited (default 80 MB) to guard against ZIP
 * bombs; exceeding it raises a `ZIP_TOO_LARGE` error.
 *
 * @param {ArrayBuffer | Uint8Array} arrayBuffer ZIP bytes.
 * @param {string} zipName Original archive file name, used only for `nameHint`
 *   and error messages.
 * @param {{ maxBytes?: number } | number} [options]
 * @returns {Promise<{ entries: Array<{ path: string, blob: Blob, name: string }>, nameHint: string }>}
 */
export async function entriesFromZip(arrayBuffer, zipName, options = {}) {
  const opts = typeof options === 'number' ? { maxBytes: options } : (options ?? {})
  const maxBytes = opts.maxBytes === undefined ? DEFAULT_MAX_BYTES : opts.maxBytes
  if (typeof maxBytes !== 'number' || !Number.isFinite(maxBytes) || maxBytes <= 0) {
    throw importError(ERROR_CODES.UNSUPPORTED_INPUT, '无效的 ZIP 大小上限：maxBytes 必须为正数。')
  }
  let bytes
  if (arrayBuffer instanceof Uint8Array) {
    bytes = arrayBuffer
  } else if (ArrayBuffer.isView(arrayBuffer)) {
    bytes = new Uint8Array(arrayBuffer.buffer, arrayBuffer.byteOffset, arrayBuffer.byteLength)
  } else if (arrayBuffer instanceof ArrayBuffer) {
    bytes = new Uint8Array(arrayBuffer)
  } else if (typeof SharedArrayBuffer !== 'undefined' && arrayBuffer instanceof SharedArrayBuffer) {
    bytes = new Uint8Array(arrayBuffer)
  } else {
    throw importError(ERROR_CODES.UNSUPPORTED_INPUT, '不支持的输入：ZIP 数据必须是 ArrayBuffer 或 Uint8Array。')
  }
  if (bytes.byteLength === 0) {
    throw importError(ERROR_CODES.EMPTY_INPUT, 'ZIP 压缩包为空，没有可导入的模型文件。')
  }
  const safeZipName = typeof zipName === 'string' ? baseName(zipName.trim().replace(/\\/g, '/')) : ''
  const zipLabel = safeZipName !== '' ? `“${safeZipName}”` : ''
  const tooLarge = () => importError(
    ERROR_CODES.ZIP_TOO_LARGE,
    `ZIP 压缩包${zipLabel}解压后的大小超过上限（${formatBytes(maxBytes)}），请精简模型文件后重试。`,
  )

  let declaredTotal = 0
  let unzipped
  try {
    unzipped = unzipSync(bytes, {
      filter(file) {
        if (isDirectoryEntry(file)) return false
        if (cleanEntryPath(file.name) === null) return false
        const size = Number.isFinite(file.originalSize)
          ? file.originalSize
          : (Number.isFinite(file.size) ? file.size : 0)
        declaredTotal += size
        if (declaredTotal > maxBytes) throw tooLarge()
        return true
      },
    })
  } catch (error) {
    if (error && error.code === ERROR_CODES.ZIP_TOO_LARGE) throw error
    throw importError(
      ERROR_CODES.UNSUPPORTED_INPUT,
      `无法读取 ZIP 文件${zipLabel}：压缩包可能已损坏或不是有效的 ZIP 格式。`,
      error,
    )
  }

  const entryMap = new Map()
  let actualTotal = 0
  for (const [rawName, data] of Object.entries(unzipped)) {
    const path = cleanEntryPath(rawName)
    if (path === null) continue
    actualTotal += data.byteLength
    if (actualTotal > maxBytes) throw tooLarge()
    const blob = new Blob([data], { type: mimeForPath(path) })
    entryMap.set(path, { path, blob, name: baseName(path) })
  }
  const entries = [...entryMap.values()]
  if (entries.length === 0) {
    throw importError(
      ERROR_CODES.EMPTY_INPUT,
      `ZIP 压缩包${zipLabel}中没有可用的模型文件（已忽略系统垃圾文件与非法路径）。`,
    )
  }
  return { entries, nameHint: nameHintFromZipName(zipName) }
}

/**
 * Resolve a file reference from a settings file against the model root.
 * Returns `{ ok: true, path, relative }` where `path` is the entry path
 * relative to the import root, or `{ ok: false }` when the reference is
 * missing/unsafe (absolute path, URL, drive letter, or escaping the root).
 */
function resolveModelReference(rootDir, rawRef) {
  if (typeof rawRef !== 'string' || rawRef.trim() === '') return { ok: false }
  if (/[\u0000-\u001f\u007f]/.test(rawRef)) return { ok: false }
  const ref = rawRef.replace(/\\/g, '/')
  if (ref.startsWith('/')) return { ok: false }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(ref)) return { ok: false }
  const stack = []
  for (const segment of ref.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (stack.length === 0) return { ok: false }
      stack.pop()
      continue
    }
    stack.push(segment)
  }
  if (stack.length === 0) return { ok: false }
  const relative = stack.join('/')
  return { ok: true, relative, path: rootDir ? `${rootDir}/${relative}` : relative }
}

function compareCandidates(a, b) {
  const depthDiff = countSlashes(a) - countSlashes(b)
  if (depthDiff !== 0) return depthDiff
  const baseA = baseName(a).toLowerCase()
  const baseB = baseName(b).toLowerCase()
  if (baseA !== baseB) return baseA < baseB ? -1 : 1
  if (a === b) return 0
  return a.toLowerCase() < b.toLowerCase() ? -1 : 1
}

/**
 * Validate a `.model3.json` candidate: parse, check required structure, and
 * confirm the referenced moc and textures exist. Optional files are checked
 * later, during normalization, so a model with missing optional files is still
 * a valid candidate.
 */
async function evaluateModel3Candidate(candidatePath, sourceByPath) {
  const invalid = message => ({
    ok: false,
    error: importError(ERROR_CODES.INVALID_MODEL3, message),
  })
  const entry = sourceByPath.get(candidatePath)
  if (!entry) {
    return invalid(`模型配置文件“${candidatePath}”不存在。`)
  }
  let text
  try {
    text = await readBlobText(entry.blob)
  } catch (error) {
    return invalid(`无法读取模型配置文件“${candidatePath}”：${errorMessage(error)}`)
  }
  text = text.replace(/^\uFEFF/, '')
  if (text.trim() === '') {
    return invalid(`模型配置文件“${candidatePath}”为空。`)
  }
  let json
  try {
    json = JSON.parse(text)
  } catch (error) {
    return invalid(`模型配置文件“${candidatePath}”不是有效的 JSON：${errorMessage(error)}`)
  }
  if (!isPlainObject(json)) {
    return invalid(`模型配置文件“${candidatePath}”的内容必须是一个 JSON 对象。`)
  }
  const fileRefs = json.FileReferences
  if (!isPlainObject(fileRefs)) {
    return invalid(`模型配置文件“${candidatePath}”无效：缺少 FileReferences 对象。`)
  }
  if (typeof fileRefs.Moc !== 'string' || fileRefs.Moc.trim() === '') {
    return invalid(`模型配置文件“${candidatePath}”无效：缺少 FileReferences.Moc（必须为非空的 .moc3 文件路径）。`)
  }
  if (!Array.isArray(fileRefs.Textures) || fileRefs.Textures.length === 0) {
    return invalid(`模型配置文件“${candidatePath}”无效：FileReferences.Textures 必须至少包含一张纹理。`)
  }
  if (!fileRefs.Textures.every(item => typeof item === 'string' && item.trim() !== '')) {
    return invalid(`模型配置文件“${candidatePath}”无效：FileReferences.Textures 中存在空的或非字符串的纹理路径。`)
  }

  const rootDir = dirName(candidatePath)
  const mocResolution = resolveModelReference(rootDir, fileRefs.Moc)
  if (!mocResolution.ok) {
    return invalid(
      `模型配置文件“${candidatePath}”引用了不安全的 Moc 路径“${fileRefs.Moc}”（不允许绝对路径、URL 或越出模型目录的路径）。`,
    )
  }
  const textureResolutions = []
  for (const textureRef of fileRefs.Textures) {
    const resolution = resolveModelReference(rootDir, textureRef)
    if (!resolution.ok) {
      return invalid(
        `模型配置文件“${candidatePath}”引用了不安全的纹理路径“${textureRef}”（不允许绝对路径、URL 或越出模型目录的路径）。`,
      )
    }
    textureResolutions.push({ ref: textureRef, path: resolution.path })
  }

  const missing = []
  const seenMissing = new Set()
  const addMissing = label => {
    if (seenMissing.has(label)) return
    seenMissing.add(label)
    missing.push(label)
  }
  if (!sourceByPath.has(mocResolution.path)) addMissing(`Moc 文件“${fileRefs.Moc}”`)
  for (const texture of textureResolutions) {
    if (!sourceByPath.has(texture.path)) addMissing(`纹理文件“${texture.ref}”`)
  }
  if (missing.length > 0) {
    return {
      ok: false,
      error: importError(
        ERROR_CODES.MISSING_REQUIRED,
        `模型缺少必需文件：${missing.join('、')}（配置文件：“${candidatePath}”）。`,
      ),
    }
  }
  return {
    ok: true,
    candidatePath,
    rootDir,
    json,
    mocPath: mocResolution.path,
    texturePaths: textureResolutions,
  }
}

/**
 * Rewrite the chosen settings JSON and allocate safe output paths for every
 * referenced file.
 */
async function buildNormalizedModel({
  candidatePath,
  rootDir,
  json,
  mocPath,
  texturePaths,
  fallbackName,
  sourceByPath,
}) {
  const warnings = []
  const fileRefs = json.FileReferences

  // --- Output path allocator -------------------------------------------------
  const usedFiles = new Set()
  const usedDirs = new Set()
  const dirMap = new Map()
  const fileMap = new Map() // original entry path (import-root-relative) -> output path
  const outputEntries = [] // referenced files, in processing order

  const settingsBase = baseName(candidatePath)
  const settingsStemRaw = stripModel3Suffix(settingsBase)
  const settingsStem = sanitizePathSegment(
    settingsStemRaw === null ? settingsBase : settingsStemRaw,
    'model',
  )
  // Always ends with the lowercase `.model3.json` that FileLoader looks for,
  // and always sits at the model root.
  const settingsOutputPath = `${settingsStem}.model3.json`
  usedFiles.add(settingsOutputPath)

  function hasFileAncestor(path) {
    let index = path.lastIndexOf('/')
    while (index !== -1) {
      if (usedFiles.has(path.slice(0, index))) return true
      index = path.lastIndexOf('/', index - 1)
    }
    return false
  }

  function allocateDir(candidate) {
    let path = candidate
    let suffix = 2
    while (usedDirs.has(path) || usedFiles.has(path) || hasFileAncestor(path)) {
      if (hasFileAncestor(path)) {
        // Parent directories are always allocated before their children, so
        // this should only be reachable if the allocator state is corrupted.
        throw importError(ERROR_CODES.INVALID_MODEL3, '模型文件路径规范化失败：目录与文件路径冲突。')
      }
      path = appendSegmentSuffix(candidate, suffix)
      suffix += 1
      if (suffix > 10000) {
        throw importError(ERROR_CODES.INVALID_MODEL3, '模型文件路径冲突过多，无法完成规范化。')
      }
    }
    usedDirs.add(path)
    return path
  }

  function allocateFile(outputDir, safeName) {
    let candidate = outputDir ? `${outputDir}/${safeName}` : safeName
    let suffix = 2
    while (usedFiles.has(candidate) || usedDirs.has(candidate) || hasFileAncestor(candidate)) {
      if (hasFileAncestor(candidate)) {
        throw importError(ERROR_CODES.INVALID_MODEL3, '模型文件路径规范化失败：目录与文件路径冲突。')
      }
      const suffixed = appendSegmentSuffix(safeName, suffix)
      candidate = outputDir ? `${outputDir}/${suffixed}` : suffixed
      suffix += 1
      if (suffix > 10000) {
        throw importError(ERROR_CODES.INVALID_MODEL3, '模型文件路径冲突过多，无法完成规范化。')
      }
    }
    usedFiles.add(candidate)
    return candidate
  }

  function mapDir(origDir) {
    if (origDir === '') return ''
    if (dirMap.has(origDir)) return dirMap.get(origDir)
    const slash = origDir.lastIndexOf('/')
    const parentOrig = slash === -1 ? '' : origDir.slice(0, slash)
    const segmentOrig = slash === -1 ? origDir : origDir.slice(slash + 1)
    const parentOut = mapDir(parentOrig)
    const safeSegment = sanitizePathSegment(segmentOrig, 'folder')
    const candidate = parentOut ? `${parentOut}/${safeSegment}` : safeSegment
    const mapped = allocateDir(candidate)
    dirMap.set(origDir, mapped)
    return mapped
  }

  async function mapReferencedFile(fullPath, fallbackKind) {
    const existing = fileMap.get(fullPath)
    if (existing !== undefined) return existing
    const source = sourceByPath.get(fullPath)
    if (!source) {
      throw importError(ERROR_CODES.MISSING_REQUIRED, `缺少模型文件“${fullPath}”。`)
    }
    const relativePath = rootDir ? fullPath.slice(rootDir.length + 1) : fullPath
    const origDir = dirName(relativePath)
    const origBase = baseName(relativePath)
    const outputDir = mapDir(origDir)
    const safeName = sanitizePathSegment(origBase, fallbackKind)
    const outputPath = allocateFile(outputDir, safeName)
    let blob
    try {
      blob = await blobForOutput(source.blob, mimeForPath(outputPath))
    } catch (error) {
      throw importError(
        ERROR_CODES.UNSUPPORTED_INPUT,
        `无法读取模型文件“${fullPath}”的内容：${errorMessage(error)}`,
        error,
      )
    }
    fileMap.set(fullPath, outputPath)
    outputEntries.push({ path: outputPath, blob })
    return outputPath
  }

  // --- Required files --------------------------------------------------------
  fileRefs.Moc = await mapReferencedFile(mocPath, 'model')
  const rewrittenTextures = []
  for (const texture of texturePaths) {
    rewrittenTextures.push(await mapReferencedFile(texture.path, 'texture'))
  }
  fileRefs.Textures = rewrittenTextures

  // --- Optional single-file references ---------------------------------------
  async function processOptionalFile(fieldName, fallbackKind) {
    if (!(fieldName in fileRefs)) return
    const raw = fileRefs[fieldName]
    if (raw === null || raw === undefined || raw === '') {
      delete fileRefs[fieldName]
      return
    }
    if (typeof raw !== 'string' || raw.trim() === '') {
      delete fileRefs[fieldName]
      warnings.push(`模型配置中的 ${fieldName} 字段格式无效，已从模型配置中移除。`)
      return
    }
    const resolution = resolveModelReference(rootDir, raw)
    if (!resolution.ok) {
      delete fileRefs[fieldName]
      warnings.push(`可选文件路径“${raw}”（${fieldName}）不安全或无效，已从模型配置中移除。`)
      return
    }
    if (!sourceByPath.has(resolution.path)) {
      delete fileRefs[fieldName]
      warnings.push(`缺少可选文件“${raw}”（${fieldName}），已从模型配置中移除。`)
      return
    }
    fileRefs[fieldName] = await mapReferencedFile(resolution.path, fallbackKind)
  }

  await processOptionalFile('Physics', 'physics')
  await processOptionalFile('Pose', 'pose')
  await processOptionalFile('DisplayInfo', 'displayinfo')
  await processOptionalFile('UserData', 'userdata')

  // --- Expressions -----------------------------------------------------------
  if ('Expressions' in fileRefs) {
    const rawExpressions = fileRefs.Expressions
    if (rawExpressions === null || rawExpressions === undefined) {
      delete fileRefs.Expressions
    } else if (!Array.isArray(rawExpressions)) {
      delete fileRefs.Expressions
      warnings.push('模型配置中的 Expressions 字段格式无效，已从模型配置中移除。')
    } else {
      const kept = []
      for (let index = 0; index < rawExpressions.length; index += 1) {
        const item = rawExpressions[index]
        const namePart = isPlainObject(item) && typeof item.Name === 'string' && item.Name.trim() !== ''
          ? `“${item.Name}”`
          : ''
        const label = namePart !== '' ? `表情${namePart}（Expressions[${index}]）` : `Expressions[${index}]`
        if (!isPlainObject(item) || typeof item.File !== 'string' || item.File.trim() === '') {
          warnings.push(`${label}缺少有效的 File 字段，已从模型配置中移除。`)
          continue
        }
        const resolution = resolveModelReference(rootDir, item.File)
        if (!resolution.ok) {
          warnings.push(`${label}的文件路径“${item.File}”不安全或无效，已从模型配置中移除。`)
          continue
        }
        if (!sourceByPath.has(resolution.path)) {
          warnings.push(`缺少可选表情文件“${item.File}”（${label}），已从模型配置中移除该表情。`)
          continue
        }
        const outputPath = await mapReferencedFile(resolution.path, 'expression')
        kept.push({ ...item, File: outputPath })
      }
      if (kept.length > 0) fileRefs.Expressions = kept
      else delete fileRefs.Expressions
    }
  }

  // --- Motions (with nested Sound files) -------------------------------------
  if ('Motions' in fileRefs) {
    const rawMotions = fileRefs.Motions
    if (rawMotions === null || rawMotions === undefined) {
      delete fileRefs.Motions
    } else if (!isPlainObject(rawMotions)) {
      delete fileRefs.Motions
      warnings.push('模型配置中的 Motions 字段格式无效，已从模型配置中移除。')
    } else {
      const keptGroups = {}
      for (const [groupName, rawList] of Object.entries(rawMotions)) {
        if (!Array.isArray(rawList)) {
          warnings.push(`动作组“${groupName}”格式无效，已从模型配置中移除。`)
          continue
        }
        const keptMotions = []
        for (let index = 0; index < rawList.length; index += 1) {
          const item = rawList[index]
          const itemLabel = `Motions.${groupName}[${index}]`
          if (!isPlainObject(item) || typeof item.File !== 'string' || item.File.trim() === '') {
            warnings.push(`动作条目“${groupName}”[${index}]缺少有效的 File 字段（${itemLabel}），已从模型配置中移除。`)
            continue
          }
          const resolution = resolveModelReference(rootDir, item.File)
          if (!resolution.ok) {
            warnings.push(`动作文件路径“${item.File}”（${itemLabel}）不安全或无效，已从模型配置中移除该动作。`)
            continue
          }
          if (!sourceByPath.has(resolution.path)) {
            warnings.push(`缺少可选动作文件“${item.File}”（${itemLabel}），已从模型配置中移除该动作。`)
            continue
          }
          const outputPath = await mapReferencedFile(resolution.path, 'motion')
          const nextItem = { ...item, File: outputPath }
          if ('Sound' in item) {
            const rawSound = item.Sound
            const soundLabel = `${itemLabel}.Sound`
            if (rawSound === null || rawSound === undefined || rawSound === '') {
              delete nextItem.Sound
            } else if (typeof rawSound !== 'string' || rawSound.trim() === '') {
              delete nextItem.Sound
              warnings.push(`动作音频字段格式无效（${soundLabel}），已从模型配置中移除该音频引用。`)
            } else {
              const soundResolution = resolveModelReference(rootDir, rawSound)
              if (!soundResolution.ok) {
                delete nextItem.Sound
                warnings.push(`音频路径“${rawSound}”（${soundLabel}）不安全或无效，已从模型配置中移除该音频引用。`)
              } else if (!sourceByPath.has(soundResolution.path)) {
                delete nextItem.Sound
                warnings.push(`缺少可选音频文件“${rawSound}”（${soundLabel}），已从模型配置中移除该音频引用。`)
              } else {
                nextItem.Sound = await mapReferencedFile(soundResolution.path, 'sound')
              }
            }
          }
          keptMotions.push(nextItem)
        }
        if (keptMotions.length > 0) {
          keptGroups[groupName] = keptMotions
        } else {
          warnings.push(`动作组“${groupName}”中没有可用动作，已从模型配置中移除该动作组。`)
        }
      }
      if (Object.keys(keptGroups).length > 0) fileRefs.Motions = keptGroups
      else delete fileRefs.Motions
    }
  }

  // --- Settings file (always first in `files`) --------------------------------
  const settingsBlob = new Blob([`${JSON.stringify(json, null, 2)}\n`], { type: 'application/json' })
  const files = [{ path: settingsOutputPath, blob: settingsBlob }, ...outputEntries]
  const totalBytes = files.reduce((sum, file) => {
    const size = file.blob && typeof file.blob.size === 'number' ? file.blob.size : 0
    return sum + size
  }, 0)
  const name = deriveModelName(fallbackName, candidatePath, rootDir)
  return {
    name,
    files,
    modelFile: settingsOutputPath,
    fileCount: files.length,
    totalBytes,
    warnings,
  }
}

/**
 * Normalize a Cubism 3/4 model import into a self-contained file set safe for
 * pixi-live2d-display's `FileLoader`.
 *
 * Only files referenced by the chosen `.model3.json` are kept (plus the
 * rewritten settings file itself). Missing required files (moc, textures) are
 * fatal; missing optional files (physics, pose, display info, user data,
 * expressions, motions, motion sounds) are removed from the settings JSON and
 * recorded in `warnings`.
 *
 * Candidate settings files are considered shallowest-directory first, then by
 * file name; the first candidate that parses and has its moc and all textures
 * present wins.
 *
 * Returned `files` paths are relative to the model root and can be assigned
 * directly to `webkitRelativePath`. `modelFile` is the settings file path
 * (always at the root, e.g. `Mark.model3.json`).
 *
 * @param {Array<{ path: string, blob: Blob }>} entries
 * @param {{ fallbackName?: string }} [options]
 * @returns {Promise<{
 *   name: string,
 *   files: Array<{ path: string, blob: Blob }>,
 *   modelFile: string,
 *   fileCount: number,
 *   totalBytes: number,
 *   warnings: string[],
 * }>}
 */
export async function normalizeModelEntries(entries, options = {}) {
  const { fallbackName } = options ?? {}
  if (!Array.isArray(entries)) {
    throw importError(ERROR_CODES.UNSUPPORTED_INPUT, '不支持的输入：模型文件条目必须是数组。')
  }

  const sourceByPath = new Map()
  for (const item of entries) {
    if (item === null || typeof item !== 'object') continue
    let rawPath = ''
    if (typeof item.path === 'string' && item.path !== '') rawPath = item.path
    else if (typeof item.webkitRelativePath === 'string' && item.webkitRelativePath !== '') rawPath = item.webkitRelativePath
    else if (typeof item.name === 'string') rawPath = item.name
    const cleaned = cleanEntryPath(rawPath)
    if (cleaned === null) continue
    const blob = item.blob !== undefined ? item.blob : (isBlobLike(item) ? item : null)
    if (!isBlobLike(blob)) {
      throw importError(ERROR_CODES.UNSUPPORTED_INPUT, `文件“${cleaned}”缺少可读取的文件内容。`)
    }
    sourceByPath.set(cleaned, { path: cleaned, blob })
  }
  if (sourceByPath.size === 0) {
    throw importError(ERROR_CODES.EMPTY_INPUT, '没有可用的模型文件，请检查所选文件夹或 ZIP 压缩包。')
  }

  const allPaths = [...sourceByPath.keys()]
  const model3Paths = allPaths.filter(isModel3SettingsPath).sort(compareCandidates)
  const model2Paths = allPaths.filter(isModel2SettingsPath).sort(compareCandidates)
  if (model3Paths.length === 0) {
    if (model2Paths.length > 0) {
      throw importError(
        ERROR_CODES.CUBISM2_UNSUPPORTED,
        `仅支持 Cubism 3/4 模型（.model3.json），检测到 Cubism 2 模型配置“${model2Paths[0]}”，无法导入。`,
      )
    }
    throw importError(
      ERROR_CODES.MODEL_NOT_FOUND,
      '未找到模型配置文件（.model3.json）。请确认选择的文件夹或 ZIP 中包含 Cubism 3/4 模型设置文件。',
    )
  }

  let chosen = null
  let firstFailure = null
  for (const candidatePath of model3Paths) {
    const evaluation = await evaluateModel3Candidate(candidatePath, sourceByPath)
    if (evaluation.ok) {
      chosen = evaluation
      break
    }
    if (firstFailure === null) firstFailure = evaluation.error
  }
  if (chosen === null) {
    throw firstFailure ?? importError(ERROR_CODES.INVALID_MODEL3, '模型配置文件无效。')
  }

  return await buildNormalizedModel({
    candidatePath: chosen.candidatePath,
    rootDir: chosen.rootDir,
    json: chosen.json,
    mocPath: chosen.mocPath,
    texturePaths: chosen.texturePaths,
    fallbackName,
    sourceByPath,
  })
}
