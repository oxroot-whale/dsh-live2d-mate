/**
 * Browser-local persistence for the Live2D Mate pet.
 *
 * Settings (position, size, selected model) live in localStorage. Imported
 * custom models are stored as Blobs in IndexedDB and never leave the browser.
 */

export const BUILTIN_MODEL_ID = 'builtin:mark'
export const BUILTIN_MODEL_NAME = 'Mark-kun'

export const SIZE_MIN = 140
export const SIZE_MAX = 440
export const OPACITY_MIN = 0.35
export const OPACITY_MAX = 1

export const DEFAULT_SETTINGS = Object.freeze({
  modelId: BUILTIN_MODEL_ID,
  size: 240,
  opacity: 1,
  x: null,
  y: null,
  speech: true,
  followCursor: true,
  reactToStatus: true,
  collapsed: false,
})

const SETTINGS_KEY = 'dsh-live2d-mate:settings:v1'
const DB_NAME = 'dsh-live2d-mate'
const DB_VERSION = 1
const MODELS_STORE = 'models'
const FILES_STORE = 'modelFiles'

function numberInRange(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.round(number)))
}

function finiteOrNull(value) {
  // `null` is the stored "use the default position" sentinel; `Number(null)`
  // would otherwise turn it into 0 and pin the pet to the top-left corner.
  if (value === null || value === undefined || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? Math.round(number) : null
}

/**
 * Coerce an untrusted settings object into the current schema.
 * @param {unknown} raw - Value read from storage or a previous version.
 * @returns {typeof DEFAULT_SETTINGS} Valid settings with safe bounds.
 */
export function sanitizeSettings(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  const modelId = typeof source.modelId === 'string' && source.modelId.length > 0
    ? source.modelId
    : BUILTIN_MODEL_ID
  const opacity = typeof source.opacity === 'number' && Number.isFinite(source.opacity)
    ? Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, Math.round(source.opacity * 100) / 100))
    : DEFAULT_SETTINGS.opacity
  return {
    modelId,
    size: numberInRange(source.size, SIZE_MIN, SIZE_MAX, DEFAULT_SETTINGS.size),
    opacity,
    x: finiteOrNull(source.x),
    y: finiteOrNull(source.y),
    speech: source.speech !== false,
    followCursor: source.followCursor !== false,
    reactToStatus: source.reactToStatus !== false,
    collapsed: source.collapsed === true,
  }
}

function safeLocalStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    // Access can throw when storage is disabled by the browser.
    return null
  }
}

/**
 * Load persisted settings, falling back to defaults on any read failure.
 * @param {Storage | null} [storage] - Storage override, mainly for tests.
 * @returns {typeof DEFAULT_SETTINGS} Settings for the pet.
 */
export function loadSettings(storage = safeLocalStorage()) {
  if (storage === null || storage === undefined) return { ...DEFAULT_SETTINGS }
  try {
    const text = storage.getItem(SETTINGS_KEY)
    if (text === null) return { ...DEFAULT_SETTINGS }
    return sanitizeSettings(JSON.parse(text))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/**
 * Persist settings; storage failures are reported through the return value
 * rather than thrown at the UI.
 * @param {typeof DEFAULT_SETTINGS} settings - Current settings.
 * @param {Storage | null} [storage] - Storage override, mainly for tests.
 * @returns {boolean} Whether the write succeeded.
 */
export function saveSettings(settings, storage = safeLocalStorage()) {
  if (storage === null || storage === undefined) return false
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(sanitizeSettings(settings)))
    return true
  } catch {
    return false
  }
}

/**
 * Remove persisted settings. Used by tests and not by normal pet operation.
 * @param {Storage | null} [storage] - Storage override, mainly for tests.
 */
export function clearSettings(storage = safeLocalStorage()) {
  if (storage === null || storage === undefined) return
  try {
    storage.removeItem(SETTINGS_KEY)
  } catch {
    // Storage may be unavailable; clearing is best effort.
  }
}

function getIdb() {
  try {
    return globalThis.indexedDB ?? null
  } catch {
    return null
  }
}

function openDatabase() {
  const idb = getIdb()
  if (idb === null) {
    const error = new Error('IndexedDB is unavailable in this browser')
    error.code = 'STORAGE_UNAVAILABLE'
    return Promise.reject(error)
  }
  return new Promise((resolve, reject) => {
    let request
    try {
      request = idb.open(DB_NAME, DB_VERSION)
    } catch (cause) {
      const error = new Error('IndexedDB could not be opened', { cause })
      error.code = 'STORAGE_UNAVAILABLE'
      reject(error)
      return
    }
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(MODELS_STORE)) {
        database.createObjectStore(MODELS_STORE, { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains(FILES_STORE)) {
        database.createObjectStore(FILES_STORE, { keyPath: 'id' })
      }
    }
    request.onblocked = () => {
      const error = new Error('IndexedDB upgrade was blocked by another tab')
      error.code = 'STORAGE_UNAVAILABLE'
      reject(error)
    }
    request.onerror = () => {
      const error = new Error('IndexedDB could not be opened', { cause: request.error })
      error.code = 'STORAGE_UNAVAILABLE'
      reject(error)
    }
    request.onsuccess = () => resolve(request.result)
  })
}

let databasePromise

function database() {
  if (databasePromise === undefined) {
    databasePromise = openDatabase().catch((error) => {
      databasePromise = undefined
      throw error
    })
  }
  return databasePromise
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed'))
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction was aborted'))
  })
}

function translateStorageError(error) {
  if (error?.name === 'QuotaExceededError' || error?.code === 'QUOTA_EXCEEDED') {
    const quota = new Error('Browser storage is full', { cause: error })
    quota.code = 'QUOTA_EXCEEDED'
    return quota
  }
  if (error?.code === 'STORAGE_UNAVAILABLE') return error
  const wrapped = new Error('Browser storage operation failed', { cause: error })
  wrapped.code = error?.name === 'QuotaExceededError' ? 'QUOTA_EXCEEDED' : 'STORAGE_ERROR'
  return wrapped
}

/**
 * List metadata of imported models, oldest first.
 * @returns {Promise<Array<{id: string, name: string, modelFile: string, fileCount: number, totalBytes: number, addedAt: number}>>}
 */
export async function listCustomModels() {
  try {
    const db = await database()
    const transaction = db.transaction(MODELS_STORE, 'readonly')
    const rows = await requestResult(transaction.objectStore(MODELS_STORE).getAll())
    return rows
      .filter(row => row !== null && typeof row === 'object' && typeof row.id === 'string')
      .sort((left, right) => (left.addedAt ?? 0) - (right.addedAt ?? 0))
  } catch (error) {
    throw translateStorageError(error)
  }
}

/**
 * Save one imported model's metadata and file blobs atomically.
 * @param {{id: string, name: string, modelFile: string, fileCount: number, totalBytes: number, addedAt: number}} meta - Model metadata.
 * @param {Array<{path: string, blob: Blob}>} files - Normalized model files.
 * @returns {Promise<void>} Resolves after both stores commit.
 */
export async function saveCustomModel(meta, files) {
  try {
    const db = await database()
    const transaction = db.transaction([MODELS_STORE, FILES_STORE], 'readwrite')
    transaction.objectStore(MODELS_STORE).put(meta)
    transaction.objectStore(FILES_STORE).put({ id: meta.id, files })
    await transactionDone(transaction)
  } catch (error) {
    throw translateStorageError(error)
  }
}

/**
 * Read one model's stored files.
 * @param {string} id - Model id.
 * @returns {Promise<Array<{path: string, blob: Blob}> | null>} Stored files, or null when absent.
 */
export async function loadCustomModelFiles(id) {
  try {
    const db = await database()
    const transaction = db.transaction(FILES_STORE, 'readonly')
    const record = await requestResult(transaction.objectStore(FILES_STORE).get(id))
    if (record === null || record === undefined || !Array.isArray(record.files)) return null
    return record.files
  } catch (error) {
    throw translateStorageError(error)
  }
}

/**
 * Remove an imported model and its files.
 * @param {string} id - Model id.
 * @returns {Promise<void>} Resolves when the transaction commits.
 */
export async function deleteCustomModel(id) {
  try {
    const db = await database()
    const transaction = db.transaction([MODELS_STORE, FILES_STORE], 'readwrite')
    transaction.objectStore(MODELS_STORE).delete(id)
    transaction.objectStore(FILES_STORE).delete(id)
    await transactionDone(transaction)
  } catch (error) {
    throw translateStorageError(error)
  }
}

/**
 * Generate an id for a newly imported custom model.
 * @returns {string} Storage and selection id.
 */
export function newCustomModelId() {
  const random = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  return `custom:${random}`
}

/**
 * Format a byte count for model metadata labels.
 * @param {number} bytes - Size in bytes.
 * @returns {string} Human readable size, such as "1.2 MB".
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`
}
