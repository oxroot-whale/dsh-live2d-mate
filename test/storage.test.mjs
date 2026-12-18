import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_MODEL_ID,
  DEFAULT_SETTINGS,
  OPACITY_MAX,
  OPACITY_MIN,
  SIZE_MAX,
  SIZE_MIN,
  clearSettings,
  formatBytes,
  loadSettings,
  sanitizeSettings,
  saveSettings,
} from '../src/client/storage.js'

function fakeStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, value) },
    removeItem: key => { values.delete(key) },
    dump: () => Object.fromEntries(values),
  }
}

test('default settings select the built-in model and enable reactions', () => {
  assert.equal(DEFAULT_SETTINGS.modelId, BUILTIN_MODEL_ID)
  assert.equal(DEFAULT_SETTINGS.speech, true)
  assert.equal(DEFAULT_SETTINGS.followCursor, true)
  assert.equal(DEFAULT_SETTINGS.reactToStatus, true)
  assert.equal(DEFAULT_SETTINGS.collapsed, false)
  assert.deepEqual(loadSettings(fakeStorage()), { ...DEFAULT_SETTINGS })
})

test('sanitizeSettings preserves null positions as the default-position sentinel', () => {
  const kept = sanitizeSettings({ ...DEFAULT_SETTINGS, size: 300, speech: false })
  assert.equal(kept.x, null)
  assert.equal(kept.y, null)
  assert.equal(kept.size, 300)
  assert.equal(kept.speech, false)
  assert.deepEqual(sanitizeSettings({ ...DEFAULT_SETTINGS, x: null, y: null }), { ...DEFAULT_SETTINGS })
  // Explicit zeros are real coordinates and must survive sanitization.
  const corner = sanitizeSettings({ ...DEFAULT_SETTINGS, x: 0, y: 0 })
  assert.equal(corner.x, 0)
  assert.equal(corner.y, 0)
})

test('sanitizeSettings clamps numeric fields and rejects malformed storage', () => {
  const sanitized = sanitizeSettings({
    modelId: 'custom:abc',
    size: 9999,
    opacity: 0,
    x: 12.6,
    y: 'nope',
    speech: 0,
    followCursor: null,
    reactToStatus: 'yes',
    collapsed: 1,
  })
  assert.equal(sanitized.modelId, 'custom:abc')
  assert.equal(sanitized.size, SIZE_MAX)
  assert.equal(sanitized.opacity, OPACITY_MIN)
  assert.equal(sanitized.x, 13)
  assert.equal(sanitized.y, null)
  assert.equal(sanitized.speech, true)
  assert.equal(sanitized.followCursor, true)
  assert.equal(sanitized.reactToStatus, true)
  assert.equal(sanitized.collapsed, false)

  const empty = sanitizeSettings(null)
  assert.deepEqual(empty, { ...DEFAULT_SETTINGS })
  assert.equal(sanitizeSettings({ size: -50 }).size, SIZE_MIN)
  assert.equal(sanitizeSettings({ opacity: 5 }).opacity, OPACITY_MAX)
  assert.equal(sanitizeSettings({ modelId: '' }).modelId, BUILTIN_MODEL_ID)
})

test('settings round-trip through storage and survive corrupt JSON', () => {
  const storage = fakeStorage()
  const next = { ...DEFAULT_SETTINGS, modelId: 'custom:pet', size: 320, x: 40, y: 60, speech: false, collapsed: true }
  assert.equal(saveSettings(next, storage), true)
  assert.deepEqual(loadSettings(storage), sanitizeSettings(next))

  const broken = fakeStorage({ 'dsh-live2d-mate:settings:v1': '{not json' })
  assert.deepEqual(loadSettings(broken), { ...DEFAULT_SETTINGS })
  clearSettings(storage)
  assert.deepEqual(loadSettings(storage), { ...DEFAULT_SETTINGS })
})

test('storage failures are swallowed on load and reported on save', () => {
  const failing = {
    getItem: () => { throw new Error('denied') },
    setItem: () => { throw new Error('quota') },
    removeItem: () => { throw new Error('denied') },
  }
  assert.deepEqual(loadSettings(failing), { ...DEFAULT_SETTINGS })
  assert.equal(saveSettings(DEFAULT_SETTINGS, failing), false)
  assert.deepEqual(loadSettings(null), { ...DEFAULT_SETTINGS })
  assert.equal(saveSettings(DEFAULT_SETTINGS, null), false)
})

test('formatBytes produces compact labels', () => {
  assert.equal(formatBytes(0), '0 KB')
  assert.equal(formatBytes(512), '1 KB')
  assert.equal(formatBytes(691_046), '675 KB')
  assert.equal(formatBytes(2 * 1024 * 1024), '2.0 MB')
  assert.equal(formatBytes(15 * 1024 * 1024), '15 MB')
})
