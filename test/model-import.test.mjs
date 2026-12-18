import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, unzipSync, strToU8 } from 'fflate'

import {
  DEFAULT_MAX_BYTES,
  ERROR_CODES,
  cleanEntryPath,
  entriesFromFileList,
  entriesFromZip,
  mimeForPath,
  normalizeModelEntries,
  sanitizePathSegment,
} from '../src/client/model-import.js'

const encoder = new TextEncoder()
const SAFE_PATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/

const MOC_BYTES = encoder.encode('MOC3\u0003\u0000\u0000\u0000')
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const WAV_BYTES = encoder.encode('RIFF....WAVEfmt ')
const JSON_BYTES = encoder.encode('{}')

function jsonBytes(value) {
  return encoder.encode(typeof value === 'string' ? value : JSON.stringify(value))
}

function toBytes(value) {
  if (value instanceof Uint8Array) return value
  if (typeof value === 'string') return encoder.encode(value)
  return new Uint8Array(value)
}

function toArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

/** Create a synthetic browser File, optionally with webkitRelativePath. */
function makeFile(path, content, { relative = true, type = '' } = {}) {
  const name = path.split('/').pop()
  const bytes = toBytes(content)
  const file = new File([bytes], name, { type })
  if (relative) {
    Object.defineProperty(file, 'webkitRelativePath', { value: path, configurable: true })
  }
  return file
}

/** Build a `{ path: content }` tree. `content` may be a string, bytes, or JSON. */
function tree(root, relFiles, settingsName, modelJson) {
  const out = {}
  const prefix = root ? `${root}/` : ''
  for (const [rel, content] of Object.entries(relFiles)) {
    if (content === undefined || content === null) continue
    out[`${prefix}${rel}`] = content
  }
  out[`${prefix}${settingsName}`] = typeof modelJson === 'string' ? modelJson : JSON.stringify(modelJson, null, 2)
  return out
}

function markModel({ refs = {}, top = {} } = {}) {
  return {
    Version: 3,
    FileReferences: {
      Moc: 'Mark.moc3',
      Textures: ['Mark.2048/texture_00.png'],
      Physics: 'Mark.physics3.json',
      UserData: 'Mark.userdata3.json',
      DisplayInfo: 'Mark.cdi3.json',
      Motions: {
        Idle: [
          { File: 'motions/mark_m01.motion3.json', FadeInTime: 0.5, FadeOutTime: 0.5 },
          { File: 'motions/mark_m02.motion3.json', FadeInTime: 0.5, FadeOutTime: 0.5 },
        ],
      },
      ...refs,
    },
    Groups: [
      { Target: 'Parameter', Name: 'LipSync', Ids: [] },
      { Target: 'Parameter', Name: 'EyeBlink', Ids: ['ParamEyeLOpen', 'ParamEyeROpen'] },
    ],
    HitAreas: [],
    ...top,
  }
}

function markTree({ root = 'Mark', model = markModel(), files = {}, settingsName = 'Mark.model3.json' } = {}) {
  const defaults = {
    'Mark.moc3': MOC_BYTES,
    'Mark.2048/texture_00.png': PNG_BYTES,
    'Mark.physics3.json': JSON_BYTES,
    'Mark.userdata3.json': JSON_BYTES,
    'Mark.cdi3.json': JSON_BYTES,
    'motions/mark_m01.motion3.json': JSON_BYTES,
    'motions/mark_m02.motion3.json': JSON_BYTES,
  }
  return tree(root, { ...defaults, ...files }, settingsName, model)
}

async function entriesFromTree(files) {
  const fileList = Object.entries(files).map(([path, content]) => makeFile(path, content))
  return entriesFromFileList(fileList)
}

async function readSettings(result) {
  const settingsFile = result.files.find(file => file.path === result.modelFile)
  assert.ok(settingsFile, 'the settings file must be present in result.files')
  return JSON.parse(await settingsFile.blob.text())
}

function collectRefs(settings) {
  const refs = [settings.FileReferences.Moc, ...settings.FileReferences.Textures]
  for (const key of ['Physics', 'Pose', 'DisplayInfo', 'UserData']) {
    if (typeof settings.FileReferences[key] === 'string') refs.push(settings.FileReferences[key])
  }
  for (const expression of settings.FileReferences.Expressions ?? []) refs.push(expression.File)
  for (const list of Object.values(settings.FileReferences.Motions ?? {})) {
    for (const motion of list) {
      refs.push(motion.File)
      if (typeof motion.Sound === 'string') refs.push(motion.Sound)
    }
  }
  return refs
}

function assertSafeOutput(result) {
  const paths = result.files.map(file => file.path)
  assert.equal(new Set(paths).size, paths.length, 'output paths must be unique')
  for (const path of paths) {
    assert.match(path, SAFE_PATH, `path must be [A-Za-z0-9._-] only: ${path}`)
    assert.ok(!path.includes('..'), `path must not contain "..": ${path}`)
    assert.equal(encodeURI(path), path, `encodeURI must be a no-op: ${path}`)
    assert.ok(path.length > 0)
  }
  assert.equal(result.fileCount, result.files.length)
  assert.equal(
    result.totalBytes,
    result.files.reduce((sum, file) => sum + file.blob.size, 0),
    'totalBytes must equal the sum of output file sizes',
  )
  assert.ok(result.modelFile.endsWith('.model3.json'))
  assert.ok(!result.modelFile.includes('/'), 'settings file must sit at the model root')
  assert.ok(paths.includes(result.modelFile))
  assert.equal(result.files[0].path, result.modelFile, 'settings file should be first in result.files')
  assert.ok(result.files.every(file => file.blob instanceof Blob))
  assert.ok(Array.isArray(result.warnings))
}

/**
 * Simulate the parts of pixi-live2d-display's FileLoader that depend on
 * paths: settings detection, `url.resolve` lookups, `encodeURI` comparisons,
 * and matching against `webkitRelativePath`. Because the settings file is at
 * the root and all references are root-relative, resolution must collapse to
 * the referenced path itself.
 */
function assertFileLoaderCompatible(result, settings) {
  const byPath = new Map(result.files.map(file => [file.path, file]))
  assert.ok(byPath.has(result.modelFile), 'FileLoader must find the settings file')
  const encodedPaths = result.files.map(file => encodeURI(file.path))
  for (const ref of collectRefs(settings)) {
    // Relative resolution from the root-level settings file yields the ref.
    const resolved = new URL(ref, `https://model.local/${result.modelFile}`).pathname.slice(1)
    assert.equal(resolved, ref, `settings ref must resolve to itself: ${ref}`)
    assert.ok(byPath.has(ref), `referenced file must exist in files: ${ref}`)
    assert.ok(encodedPaths.includes(ref), `encodeURI(file path) must equal the resolved ref: ${ref}`)
    // No URL-reserved or non-ASCII bytes that would make url.resolve/encodeURI diverge.
    assert.equal(decodeURI(ref), ref)
    assert.doesNotMatch(ref, /[ %#?&+]/)
  }
  // The settings file must be the only file whose name ends with model3.json /
  // model.json, otherwise FileLoader's `files.find(...)` could pick the wrong one.
  const settingsCandidates = result.files.filter(file => file.path.split('/').pop().endsWith('model3.json') || file.path.split('/').pop().endsWith('model.json'))
  assert.equal(settingsCandidates.length, 1, 'only one file may look like a settings file')
  assert.equal(settingsCandidates[0].path, result.modelFile)
}

function makeZip(files) {
  const zippable = {}
  for (const [path, content] of Object.entries(files)) {
    if (content === undefined || content === null) continue
    zippable[path] = typeof content === 'string' ? strToU8(content) : toBytes(content)
  }
  return zipSync(zippable)
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

test('mimeForPath maps common Live2D asset extensions', () => {
  assert.equal(mimeForPath('Mark.2048/texture_00.png'), 'image/png')
  assert.equal(mimeForPath('Mark.MODEL3.JSON'), 'application/json')
  assert.equal(mimeForPath('Mark.moc3'), 'application/octet-stream')
  assert.equal(mimeForPath('Mark.motion3.json'), 'application/json')
  assert.equal(mimeForPath('sounds/tap.wav'), 'audio/wav')
  assert.equal(mimeForPath('bgm.mp3'), 'audio/mpeg')
  assert.equal(mimeForPath('texture.webp?x=1'), 'image/webp')
  assert.equal(mimeForPath('no-extension'), 'application/octet-stream')
  assert.equal(mimeForPath(''), 'application/octet-stream')
})

test('cleanEntryPath and sanitizePathSegment enforce safe paths', () => {
  assert.equal(cleanEntryPath('Mark\\Mark.model3.json'), 'Mark/Mark.model3.json')
  assert.equal(cleanEntryPath('./Mark//Mark.moc3'), 'Mark/Mark.moc3')
  assert.equal(cleanEntryPath('Mark/sub/../Mark.moc3'), null)
  for (const bad of [
    '../evil.model3.json',
    'Mark/../../evil',
    '/abs/model3.json',
    'C:\\models\\x',
    'C:/models/x',
    'http://evil/x.png',
    'file:///x',
    '__MACOSX/x',
    'Mark/__MACOSX/x',
    'Mark/.DS_Store',
    'Mark/Thumbs.db',
    'Mark/._Mark.model3.json',
    'dir/',
    '',
  ]) {
    assert.equal(cleanEntryPath(bad), null, `expected rejection: ${JSON.stringify(bad)}`)
  }

  assert.equal(sanitizePathSegment('我的 模型', 'model'), 'model')
  assert.equal(sanitizePathSegment('Mark 2048', 'folder'), 'Mark_2048')
  assert.equal(sanitizePathSegment('Mark.2048', 'folder'), 'Mark.2048')
  assert.equal(sanitizePathSegment('texture 00.png', 'texture'), 'texture_00.png')
  assert.equal(sanitizePathSegment('待机 01.motion3.json', 'motion'), '01.motion3.json')
  assert.equal(sanitizePathSegment('café.png', 'texture'), 'cafe.png')
  assert.equal(sanitizePathSegment('...', 'fallback'), 'fallback')
  for (const raw of ['a b#c.png', '模型.moc3', 'a%20b.png', '..\\..\\x', 'a:b/c', '😀.json']) {
    const safe = sanitizePathSegment(raw, 'file')
    assert.match(safe, /^[A-Za-z0-9._-]+$/, `unsafe output for ${raw}: ${safe}`)
  }
})

// ---------------------------------------------------------------------------
// File-list import
// ---------------------------------------------------------------------------

test('entriesFromFileList accepts File[] and derives nameHint', async () => {
  const files = [
    makeFile('Pack/Model/Model.model3.json', '{}'),
    makeFile('Pack/Model/Model.moc3', MOC_BYTES),
  ]
  const { entries, nameHint } = await entriesFromFileList(files)
  assert.equal(nameHint, 'Pack', 'nameHint is the top-level folder of the first entry')
  assert.deepEqual(entries.map(entry => entry.path), ['Pack/Model/Model.model3.json', 'Pack/Model/Model.moc3'])
  assert.ok(entries.every(entry => entry.blob instanceof Blob))
  assert.equal(entries[0].name, 'Model.model3.json')

  // Flat files with no webkitRelativePath: fall back to the model file name.
  const flat = [
    makeFile('Mark.model3.json', '{}', { relative: false }),
    makeFile('Mark.moc3', MOC_BYTES, { relative: false }),
  ]
  const flatResult = await entriesFromFileList(flat)
  assert.equal(flatResult.nameHint, 'Mark')

  // First file at the root, settings inside a directory: use that directory.
  const rootFirst = [
    makeFile('readme.txt', 'hi', { relative: false }),
    makeFile('sub/Model.model3.json', '{}'),
  ]
  const subResult = await entriesFromFileList(rootFirst)
  assert.equal(subResult.nameHint, 'sub')

  // Array-like object with `length` also works (FileList is array-like).
  const arrayLike = { 0: makeFile('A/A.model3.json', '{}'), 1: makeFile('A/A.moc3', MOC_BYTES), length: 2 }
  const arrayLikeResult = await entriesFromFileList(arrayLike)
  assert.equal(arrayLikeResult.nameHint, 'A')
  assert.equal(arrayLikeResult.entries.length, 2)
})

test('entriesFromFileList ignores junk, unsafe paths and normalizes backslashes', async () => {
  const files = [
    makeFile('Mark/.DS_Store', 'junk'),
    makeFile('Mark/Thumbs.db', 'junk'),
    makeFile('Mark/._Mark.moc3', 'junk'),
    makeFile('__MACOSX/Mark/._Mark.moc3', 'junk'),
    makeFile('../evil/Evil.model3.json', '{}'),
    makeFile('/absolute/Evil.model3.json', '{}'),
    makeFile('C:\\evil\\Evil.model3.json', '{}'),
    makeFile('https://evil.example/Evil.model3.json', '{}'),
    makeFile('Mark\\Mark.moc3', MOC_BYTES),
    makeFile('Mark\\Mark.model3.json', JSON.stringify(markModel())),
  ]
  const { entries, nameHint } = await entriesFromFileList(files)
  assert.equal(nameHint, 'Mark')
  assert.deepEqual(entries.map(entry => entry.path), ['Mark/Mark.moc3', 'Mark/Mark.model3.json'])

  await assert.rejects(entriesFromFileList([]), error => {
    assert.equal(error.code, ERROR_CODES.EMPTY_INPUT)
    return true
  })
  await assert.rejects(entriesFromFileList([makeFile('../evil.model3.json', '{}')]), error => {
    assert.equal(error.code, ERROR_CODES.EMPTY_INPUT)
    return true
  })
  await assert.rejects(entriesFromFileList('not-a-file-list'), error => {
    assert.equal(error.code, ERROR_CODES.UNSUPPORTED_INPUT)
    return true
  })
})

// ---------------------------------------------------------------------------
// Basic normalization
// ---------------------------------------------------------------------------

test('normalizes a standard Mark model, keeps only referenced files and preserves metadata', async () => {
  const model = markModel()
  const files = markTree({ files: { 'README.txt': 'not referenced', 'unused/extra.png': PNG_BYTES } })
  const { entries, nameHint } = await entriesFromTree(files)
  assert.equal(nameHint, 'Mark')
  assert.equal(entries.length, Object.keys(files).length)

  const result = await normalizeModelEntries(entries)
  assert.equal(result.name, 'Mark')
  assert.equal(result.modelFile, 'Mark.model3.json')
  assert.deepEqual(result.warnings, [])
  assertSafeOutput(result)

  const expectedPaths = [
    'Mark.model3.json',
    'Mark.moc3',
    'Mark.2048/texture_00.png',
    'Mark.physics3.json',
    'Mark.userdata3.json',
    'Mark.cdi3.json',
    'motions/mark_m01.motion3.json',
    'motions/mark_m02.motion3.json',
  ]
  assert.deepEqual(result.files.map(file => file.path).sort(), expectedPaths.sort())
  assert.equal(result.fileCount, 8)
  assert.ok(!result.files.some(file => file.path.includes('README') || file.path.includes('unused')))

  const settings = await readSettings(result)
  assert.deepEqual(settings.FileReferences, model.FileReferences)
  assert.deepEqual(settings.Groups, model.Groups)
  assert.deepEqual(settings.HitAreas, model.HitAreas)
  assert.equal(settings.Version, 3)
  assert.equal(settings.FileReferences.Motions.Idle[0].FadeInTime, 0.5)
  assert.equal(settings.FileReferences.Motions.Idle[1].FadeOutTime, 0.5)
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)

  // MIME types on output blobs.
  const byPath = new Map(result.files.map(file => [file.path, file]))
  assert.equal(byPath.get('Mark.model3.json').blob.type, 'application/json')
  assert.equal(byPath.get('Mark.moc3').blob.type, 'application/octet-stream')
  assert.equal(byPath.get('Mark.2048/texture_00.png').blob.type, 'image/png')
  assert.equal(byPath.get('motions/mark_m01.motion3.json').blob.type, 'application/json')
  // Output bytes are preserved for non-settings files.
  assert.deepEqual(new Uint8Array(await byPath.get('Mark.2048/texture_00.png').blob.arrayBuffer()), PNG_BYTES)
  assert.deepEqual(new Uint8Array(await byPath.get('Mark.moc3').blob.arrayBuffer()), MOC_BYTES)
})

function assertModelRefsResolve(result, settings) {
  const byPath = new Map(result.files.map(file => [file.path, file]))
  const refs = collectRefs(settings)
  assert.ok(refs.length > 0)
  for (const ref of refs) {
    assert.match(ref, SAFE_PATH, `rewritten ref must be safe: ${ref}`)
    assert.ok(!ref.includes('..'), `rewritten ref must not traverse: ${ref}`)
    assert.ok(byPath.has(ref), `rewritten ref must exist in files: ${ref}`)
  }
}

test('name priority: fallbackName, then settings root directory, then model file name', async () => {
  const { entries } = await entriesFromTree(markTree())
  assert.equal((await normalizeModelEntries(entries)).name, 'Mark')
  assert.equal((await normalizeModelEntries(entries, { fallbackName: '  My Pet.zip  ' })).name, 'My Pet')
  assert.equal((await normalizeModelEntries(entries, { fallbackName: 'Custom.model3.json' })).name, 'Custom')
  assert.equal((await normalizeModelEntries(entries, { fallbackName: 'Mark 1.0' })).name, 'Mark 1.0')
  assert.equal((await normalizeModelEntries(entries, { fallbackName: '  ' })).name, 'Mark')

  // Flat model at the import root: fall back to the model file name.
  const flat = await entriesFromTree(markTree({ root: '' }))
  assert.equal((await normalizeModelEntries(flat.entries)).name, 'Mark')

  // Nested model: the directory containing the settings file wins when no
  // fallbackName is supplied, while nameHint is the top-level folder.
  const nested = await entriesFromTree(markTree({ root: 'Pack/Mark' }))
  assert.equal(nested.nameHint, 'Pack')
  assert.equal((await normalizeModelEntries(nested.entries)).name, 'Mark')
  assert.equal((await normalizeModelEntries(nested.entries, { fallbackName: nested.nameHint })).name, 'Pack')
  const nestedResult = await normalizeModelEntries(nested.entries)
  assert.equal(nestedResult.modelFile, 'Mark.model3.json')
  assert.ok(nestedResult.files.every(file => !file.path.startsWith('Pack/')), 'paths must be relative to the model root')
  assert.deepEqual(nestedResult.files.map(file => file.path).sort(), [
    'Mark.2048/texture_00.png',
    'Mark.cdi3.json',
    'Mark.moc3',
    'Mark.model3.json',
    'Mark.physics3.json',
    'Mark.userdata3.json',
    'motions/mark_m01.motion3.json',
    'motions/mark_m02.motion3.json',
  ].sort())
})

test('spaces and CJK paths become pure ASCII while display name stays readable', async () => {
  const model = {
    Version: 3,
    FileReferences: {
      Moc: '我的 模型.moc3',
      Textures: ['贴图 目录/texture 00.png', '贴图 目录/texture 01.png'],
      Physics: '物理 配置.json',
      Expressions: [{ Name: '开心', File: '表情/开心 01.exp3.json' }],
      Motions: {
        Idle: [{ File: '动作 组/待机 01.motion3.json', Sound: '音效/点击 01.wav', FadeInTime: 0.5 }],
      },
    },
    Groups: [{ Target: 'Parameter', Name: 'EyeBlink', Ids: ['ParamEyeLOpen'] }],
    HitAreas: [],
  }
  const files = tree(
    '我的 模型',
    {
      '我的 模型.moc3': MOC_BYTES,
      '贴图 目录/texture 00.png': PNG_BYTES,
      '贴图 目录/texture 01.png': PNG_BYTES,
      '物理 配置.json': JSON_BYTES,
      '表情/开心 01.exp3.json': JSON_BYTES,
      '动作 组/待机 01.motion3.json': JSON_BYTES,
      '音效/点击 01.wav': WAV_BYTES,
      '未引用 文件.png': PNG_BYTES,
    },
    '我的 模型.model3.json',
    model,
  )
  const { entries, nameHint } = await entriesFromTree(files)
  assert.equal(nameHint, '我的 模型')

  const result = await normalizeModelEntries(entries, { fallbackName: nameHint })
  assert.equal(result.name, '我的 模型')
  assert.deepEqual(result.warnings, [])
  assertSafeOutput(result)
  assert.equal(result.modelFile, 'model.model3.json')

  const settings = await readSettings(result)
  assert.equal(settings.FileReferences.Moc, 'model.moc3')
  assert.deepEqual(settings.FileReferences.Textures, ['folder/texture_00.png', 'folder/texture_01.png'])
  assert.equal(settings.FileReferences.Physics, 'physics.json')
  assert.deepEqual(settings.FileReferences.Expressions, [{ Name: '开心', File: 'folder-2/01.exp3.json' }])
  assert.equal(settings.FileReferences.Motions.Idle[0].File, 'folder-3/01.motion3.json')
  assert.equal(settings.FileReferences.Motions.Idle[0].Sound, 'folder-4/01.wav')
  assert.equal(settings.FileReferences.Motions.Idle[0].FadeInTime, 0.5)
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)

  assert.deepEqual(result.files.map(file => file.path).sort(), [
    'folder-2/01.exp3.json',
    'folder-3/01.motion3.json',
    'folder-4/01.wav',
    'folder/texture_00.png',
    'folder/texture_01.png',
    'model.moc3',
    'model.model3.json',
    'physics.json',
  ])
  assert.equal(result.fileCount, 8)
  // Unreferenced CJK file is dropped; original bytes survive where referenced.
  assert.ok(!result.files.some(file => file.path.includes('未引用')))
  const byPath = new Map(result.files.map(file => [file.path, file]))
  assert.equal(byPath.get('model.model3.json').blob.type, 'application/json')
  assert.equal(byPath.get('model.moc3').blob.type, 'application/octet-stream')
  assert.equal(byPath.get('folder/texture_00.png').blob.type, 'image/png')
  assert.equal(byPath.get('folder-4/01.wav').blob.type, 'audio/wav')
  assert.deepEqual(new Uint8Array(await byPath.get('folder-4/01.wav').blob.arrayBuffer()), WAV_BYTES)

  // Without fallbackName the CJK root directory name is still used for display.
  const noFallback = await normalizeModelEntries(entries)
  assert.equal(noFallback.name, '我的 模型')
})

test('colliding sanitized paths and file/directory clashes are disambiguated', async () => {
  const model = {
    Version: 3,
    FileReferences: {
      Moc: 'Mark.moc3',
      Textures: ['t 1.png', 't_1.png', 'docs/x.png', '贴图 目录/a.png', '贴图_目录/b.png'],
      Physics: 'docs',
      Motions: {
        Idle: [{ File: 'M g.motion3.json' }, { File: 'M_g.motion3.json' }],
      },
    },
    Groups: [],
    HitAreas: [],
  }
  const files = tree(
    'Mark',
    {
      'Mark.moc3': MOC_BYTES,
      't 1.png': new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      't_1.png': new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
      'docs/x.png': PNG_BYTES,
      '贴图 目录/a.png': new Uint8Array([1]),
      '贴图_目录/b.png': new Uint8Array([2, 3]),
      docs: JSON_BYTES,
      'M g.motion3.json': JSON_BYTES,
      'M_g.motion3.json': JSON_BYTES,
    },
    'Mark.model3.json',
    model,
  )
  const { entries } = await entriesFromTree(files)
  const result = await normalizeModelEntries(entries)
  assertSafeOutput(result)
  assert.deepEqual(result.warnings, [])

  const settings = await readSettings(result)
  assert.equal(settings.FileReferences.Moc, 'Mark.moc3')
  assert.deepEqual(settings.FileReferences.Textures, [
    't_1.png',
    't_1-2.png',
    'docs/x.png',
    'folder/a.png',
    'folder-2/b.png',
  ])
  // Root file "docs" collides with the "docs/" directory and is renamed.
  assert.equal(settings.FileReferences.Physics, 'docs-2')
  assert.deepEqual(settings.FileReferences.Motions.Idle.map(motion => motion.File), [
    'M_g.motion3.json',
    'M_g-2.motion3.json',
  ])
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)

  assert.equal(result.fileCount, 10)
  assert.equal(new Set(result.files.map(file => file.path)).size, result.fileCount)
  // Colliding files keep their own bytes (not overwritten).
  const byPath = new Map(result.files.map(file => [file.path, file]))
  assert.equal((await byPath.get('t_1.png').blob.arrayBuffer()).byteLength, 10)
  assert.equal((await byPath.get('t_1-2.png').blob.arrayBuffer()).byteLength, 11)
  assert.equal((await byPath.get('folder/a.png').blob.arrayBuffer()).byteLength, 1)
  assert.equal((await byPath.get('folder-2/b.png').blob.arrayBuffer()).byteLength, 2)
})

test('duplicate references share a single output file', async () => {
  const model = {
    Version: 3,
    FileReferences: {
      Moc: 'Mark.moc3',
      Textures: ['tex.png', 'tex.png'],
    },
  }
  const { entries } = await entriesFromTree(tree('Mark', { 'Mark.moc3': MOC_BYTES, 'tex.png': PNG_BYTES }, 'Mark.model3.json', model))
  const result = await normalizeModelEntries(entries)
  assertSafeOutput(result)
  assert.deepEqual(result.files.map(file => file.path), ['Mark.model3.json', 'Mark.moc3', 'tex.png'])
  const settings = await readSettings(result)
  assert.deepEqual(settings.FileReferences.Textures, ['tex.png', 'tex.png'])
  assertModelRefsResolve(result, settings)
})

test('settings file is renamed to a safe lowercase .model3.json at the model root', async () => {
  const model = { Version: 3, FileReferences: { Moc: 'M.moc3', Textures: ['T.PNG'] } }
  const files = tree(
    'Pack',
    { 'M.moc3': MOC_BYTES, 'T.PNG': PNG_BYTES },
    'My Model.Model3.JSON',
    model,
  )
  const { entries } = await entriesFromTree(files)
  const result = await normalizeModelEntries(entries, { fallbackName: '  Custom Pet.zip ' })
  assert.equal(result.name, 'Custom Pet')
  assert.equal(result.modelFile, 'My_Model.model3.json')
  assert.equal(result.files[0].path, 'My_Model.model3.json')
  assertSafeOutput(result)
  const settings = await readSettings(result)
  assert.equal(settings.FileReferences.Moc, 'M.moc3')
  assert.deepEqual(settings.FileReferences.Textures, ['T.PNG'])
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)

  // Without fallbackName, the model root directory name is the display name.
  assert.equal((await normalizeModelEntries(entries)).name, 'Pack')
})

// ---------------------------------------------------------------------------
// Required and optional files
// ---------------------------------------------------------------------------

test('missing required moc or textures throws MISSING_REQUIRED with file names', async () => {
  {
    const { entries } = await entriesFromTree(markTree({ files: { 'Mark.moc3': undefined } }))
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.ok(error instanceof Error)
      assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED)
      assert.match(error.message, /缺少必需文件/)
      assert.match(error.message, /Mark\.moc3/)
      assert.match(error.message, /Mark\.model3\.json/)
      return true
    })
  }
  {
    const { entries } = await entriesFromTree(markTree({ files: { 'Mark.2048/texture_00.png': undefined } }))
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED)
      assert.match(error.message, /Mark\.2048\/texture_00\.png/)
      return true
    })
  }
  {
    const { entries } = await entriesFromTree(markTree({
      files: { 'Mark.moc3': undefined, 'Mark.2048/texture_00.png': undefined },
    }))
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED)
      assert.match(error.message, /Moc 文件“Mark\.moc3”/)
      assert.match(error.message, /纹理文件“Mark\.2048\/texture_00\.png”/)
      return true
    })
  }
  {
    const model = markModel({ refs: { Textures: ['Mark.2048/texture_00.png', 'Mark.2048/missing.png'] } })
    const { entries } = await entriesFromTree(markTree({ model }))
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED)
      assert.match(error.message, /Mark\.2048\/missing\.png/)
      assert.doesNotMatch(error.message, /texture_00\.png/)
      return true
    })
  }
})

test('missing optional files are pruned from settings and reported as warnings', async () => {
  const model = {
    Version: 3,
    FileReferences: {
      Moc: 'Mark.moc3',
      Textures: ['Mark.2048/texture_00.png'],
      Physics: 'Mark.physics3.json',
      Pose: 'Mark.pose3.json',
      DisplayInfo: 'Mark.cdi3.json',
      UserData: 'Mark.userdata3.json',
      Expressions: [
        { Name: 'Happy', File: 'exp/happy.exp3.json' },
        { Name: 'Sad', File: 'exp/sad.exp3.json' },
      ],
      Motions: {
        Idle: [
          { File: 'motions/idle.motion3.json', FadeInTime: 0.5, Sound: 'sounds/idle.wav' },
          { File: 'motions/missing.motion3.json', FadeInTime: 0.2 },
        ],
        Tap: [{ File: 'motions/tap.motion3.json', Sound: 'sounds/missing.wav' }],
        Empty: [],
      },
    },
    Groups: [{ Target: 'Parameter', Name: 'EyeBlink', Ids: ['ParamEyeLOpen'] }],
    HitAreas: [{ Id: 'HitArea', Name: 'Body' }],
    Custom: { keep: true },
  }
  const files = tree(
    'Mark',
    {
      'Mark.moc3': MOC_BYTES,
      'Mark.2048/texture_00.png': PNG_BYTES,
      'exp/happy.exp3.json': JSON_BYTES,
      'motions/idle.motion3.json': JSON_BYTES,
      'motions/tap.motion3.json': JSON_BYTES,
    },
    'Mark.model3.json',
    model,
  )
  const { entries } = await entriesFromTree(files)
  const result = await normalizeModelEntries(entries)
  assertSafeOutput(result)
  const settings = await readSettings(result)
  const refs = settings.FileReferences

  for (const field of ['Physics', 'Pose', 'DisplayInfo', 'UserData']) {
    assert.equal(field in refs, false, `${field} should be removed`)
  }
  assert.deepEqual(refs.Expressions, [{ Name: 'Happy', File: 'exp/happy.exp3.json' }])
  assert.deepEqual(Object.keys(refs.Motions), ['Idle', 'Tap'])
  assert.equal(refs.Motions.Idle.length, 1)
  assert.equal(refs.Motions.Idle[0].File, 'motions/idle.motion3.json')
  assert.equal(refs.Motions.Idle[0].FadeInTime, 0.5)
  assert.equal('Sound' in refs.Motions.Idle[0], false)
  assert.equal(refs.Motions.Tap[0].File, 'motions/tap.motion3.json')
  assert.equal('Sound' in refs.Motions.Tap[0], false)
  assert.deepEqual(settings.Groups, model.Groups)
  assert.deepEqual(settings.HitAreas, model.HitAreas)
  assert.deepEqual(settings.Custom, { keep: true })
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)

  const warningText = result.warnings.join('\n')
  for (const missing of [
    'Mark.physics3.json',
    'Mark.pose3.json',
    'Mark.cdi3.json',
    'Mark.userdata3.json',
    'exp/sad.exp3.json',
    'motions/missing.motion3.json',
    'sounds/idle.wav',
    'sounds/missing.wav',
  ]) {
    assert.ok(warningText.includes(missing), `warnings should mention ${missing}:\n${warningText}`)
  }
  assert.ok(result.warnings.some(warning => warning.includes('动作组“Empty”')), 'empty motion group removal is reported')
  assert.ok(result.warnings.some(warning => warning.includes('Physics')))
  assert.ok(result.warnings.some(warning => warning.includes('Expressions[1]')))

  assert.deepEqual(result.files.map(file => file.path).sort(), [
    'Mark.2048/texture_00.png',
    'Mark.moc3',
    'Mark.model3.json',
    'exp/happy.exp3.json',
    'motions/idle.motion3.json',
    'motions/tap.motion3.json',
  ])
  assert.equal(result.fileCount, 6)
})

test('sound references keep working when present and are rewritten to safe paths', async () => {
  const model = {
    Version: 3,
    FileReferences: {
      Moc: 'Mark.moc3',
      Textures: ['tex.png'],
      Motions: {
        TapBody: [{ File: 'motions/tap.motion3.json', Sound: '音效/点击 01.wav' }],
      },
    },
  }
  const files = tree(
    'Mark',
    {
      'Mark.moc3': MOC_BYTES,
      'tex.png': PNG_BYTES,
      'motions/tap.motion3.json': JSON_BYTES,
      '音效/点击 01.wav': WAV_BYTES,
    },
    'Mark.model3.json',
    model,
  )
  const { entries } = await entriesFromTree(files)
  const result = await normalizeModelEntries(entries)
  assert.deepEqual(result.warnings, [])
  assertSafeOutput(result)
  const settings = await readSettings(result)
  const soundPath = settings.FileReferences.Motions.TapBody[0].Sound
  assert.match(soundPath, SAFE_PATH)
  assert.ok(soundPath.endsWith('.wav'))
  assert.ok(result.files.some(file => file.path === soundPath && file.blob.type === 'audio/wav'))
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)
})

test('malformed optional fields and motion entries are pruned without breaking the model', async () => {
  const model = {
    Version: 3,
    FileReferences: {
      Moc: 'Mark.moc3',
      Textures: ['tex.png'],
      Physics: { bad: true },
      Pose: 42,
      DisplayInfo: '',
      UserData: null,
      Expressions: 'not-an-array',
      Motions: {
        Good: [
          { File: 'motions/good.motion3.json' },
          { File: 'motions/ok.motion3.json', Sound: 123 },
          { Sound: 'sounds/orphan.wav' },
          'not-an-object',
          { File: 'motions/missing.motion3.json' },
        ],
        BadList: 'not-an-array',
        BadItems: [null],
      },
    },
    Groups: [{ Target: 'Parameter', Name: 'EyeBlink', Ids: ['ParamEyeLOpen'] }],
  }
  const files = tree(
    'Mark',
    {
      'Mark.moc3': MOC_BYTES,
      'tex.png': PNG_BYTES,
      'motions/good.motion3.json': JSON_BYTES,
      'motions/ok.motion3.json': JSON_BYTES,
    },
    'Mark.model3.json',
    model,
  )
  const { entries } = await entriesFromTree(files)
  const result = await normalizeModelEntries(entries)
  assertSafeOutput(result)
  const settings = await readSettings(result)
  const refs = settings.FileReferences
  for (const field of ['Physics', 'Pose', 'DisplayInfo', 'UserData', 'Expressions']) {
    assert.equal(field in refs, false, `${field} should be removed`)
  }
  assert.deepEqual(Object.keys(refs.Motions), ['Good'])
  assert.deepEqual(refs.Motions.Good, [
    { File: 'motions/good.motion3.json' },
    { File: 'motions/ok.motion3.json' },
  ])
  assert.deepEqual(settings.Groups, model.Groups)
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)

  const warningText = result.warnings.join('\n')
  assert.ok(warningText.includes('Physics'))
  assert.ok(warningText.includes('Pose'))
  assert.ok(warningText.includes('Expressions'))
  assert.ok(warningText.includes('Motions.Good[1].Sound'))
  assert.ok(warningText.includes('BadList'))
  assert.ok(warningText.includes('BadItems'))
  assert.deepEqual(result.files.map(file => file.path).sort(), [
    'Mark.model3.json',
    'Mark.moc3',
    'motions/good.motion3.json',
    'motions/ok.motion3.json',
    'tex.png',
  ].sort())
  assert.equal(result.fileCount, 5)
})

// ---------------------------------------------------------------------------
// Error codes: Cubism 2, missing settings, malformed settings
// ---------------------------------------------------------------------------

test('Cubism 2, missing settings and empty inputs produce distinct error codes', async () => {
  const legacyModel = { Version: 2, model: 'Legacy.moc', textures: ['Legacy.png'], physics: 'Legacy.physics.json' }
  const legacy = await entriesFromTree({
    'Legacy/Legacy.model.json': JSON.stringify(legacyModel),
    'Legacy/Legacy.moc': MOC_BYTES,
    'Legacy/Legacy.png': PNG_BYTES,
  })
  await assert.rejects(normalizeModelEntries(legacy.entries), error => {
    assert.equal(error.code, ERROR_CODES.CUBISM2_UNSUPPORTED)
    assert.match(error.message, /Cubism 3\/4/)
    assert.match(error.message, /Legacy\.model\.json/)
    return true
  })

  const noSettings = await entriesFromTree({ 'Model/readme.txt': 'hello', 'Model/a.png': PNG_BYTES })
  await assert.rejects(normalizeModelEntries(noSettings.entries), error => {
    assert.equal(error.code, ERROR_CODES.MODEL_NOT_FOUND)
    assert.match(error.message, /\.model3\.json/)
    return true
  })

  // Empty entries and junk-only entries.
  await assert.rejects(normalizeModelEntries([]), error => {
    assert.equal(error.code, ERROR_CODES.EMPTY_INPUT)
    return true
  })
  await assert.rejects(
    normalizeModelEntries([{ path: '__MACOSX/._x', blob: new Blob(['junk']) }]),
    error => {
      assert.equal(error.code, ERROR_CODES.EMPTY_INPUT)
      return true
    },
  )

  // Invalid input shapes.
  await assert.rejects(normalizeModelEntries('nope'), error => {
    assert.equal(error.code, ERROR_CODES.UNSUPPORTED_INPUT)
    return true
  })
  await assert.rejects(
    normalizeModelEntries([{ path: 'Mark/Mark.model3.json' }]),
    error => {
      assert.equal(error.code, ERROR_CODES.UNSUPPORTED_INPUT)
      return true
    },
  )

  // A broken .model3.json next to a Cubism 2 settings file reports the
  // Cubism 3/4 settings error, not CUBISM2_UNSUPPORTED.
  const mixed = await entriesFromTree({
    'Model/Model.model3.json': JSON.stringify({ Version: 3, FileReferences: { Moc: 'Model.moc3', Textures: [] } }),
    'Model/Model.moc3': MOC_BYTES,
    'Model/Legacy.model.json': JSON.stringify(legacyModel),
  })
  await assert.rejects(normalizeModelEntries(mixed.entries), error => {
    assert.equal(error.code, ERROR_CODES.INVALID_MODEL3)
    assert.match(error.message, /Textures/)
    return true
  })
})

test('malformed model3 settings throw INVALID_MODEL3 with readable details', async () => {
  const cases = [
    { json: '{not valid json', pattern: /JSON/ },
    { json: JSON.stringify([]), pattern: /JSON 对象/ },
    { json: JSON.stringify({ Version: 3 }), pattern: /FileReferences/ },
    { json: JSON.stringify({ Version: 3, FileReferences: { Textures: ['a.png'] } }), pattern: /Moc/ },
    { json: JSON.stringify({ Version: 3, FileReferences: { Moc: 'a.moc3', Textures: [] } }), pattern: /Textures/ },
    { json: JSON.stringify({ Version: 3, FileReferences: { Moc: 'a.moc3', Textures: [123] } }), pattern: /Textures/ },
    { json: JSON.stringify({ Version: 3, FileReferences: { Moc: 'a.moc3', Textures: [''] } }), pattern: /Textures/ },
    { json: '', pattern: /为空/ },
  ]
  for (const { json, pattern } of cases) {
    const { entries } = await entriesFromTree(tree('M', { 'a.moc3': MOC_BYTES, 'a.png': PNG_BYTES }, 'M.model3.json', json))
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.equal(error.code, ERROR_CODES.INVALID_MODEL3, `json=${json}`)
      assert.match(error.message, pattern)
      assert.match(error.message, /M\.model3\.json/)
      return true
    })
  }
})

// ---------------------------------------------------------------------------
// Path traversal / unsafe references
// ---------------------------------------------------------------------------

test('unsafe references and entries never escape the model root or output', async () => {
  // Required moc escapes the model root: rejected even if the file exists at
  // the import root.
  {
    const model = { Version: 3, FileReferences: { Moc: '../outside.moc3', Textures: ['t.png'] } }
    const entries = [
      { path: 'Mark/Mark.model3.json', blob: new Blob([JSON.stringify(model)]) },
      { path: 'Mark/t.png', blob: new Blob([PNG_BYTES]) },
      { path: 'outside.moc3', blob: new Blob([MOC_BYTES]) },
    ]
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.equal(error.code, ERROR_CODES.INVALID_MODEL3)
      assert.match(error.message, /不安全/)
      assert.match(error.message, /\.\.\/outside\.moc3/)
      return true
    })
  }
  // URL and absolute texture references are rejected as unsafe.
  for (const textureRef of ['https://example.com/t.png', '/abs/t.png', 'C:\\abs\\t.png']) {
    const model = { Version: 3, FileReferences: { Moc: 'm.moc3', Textures: [textureRef] } }
    const entries = [
      { path: 'Mark/Mark.model3.json', blob: new Blob([JSON.stringify(model)]) },
      { path: 'Mark/m.moc3', blob: new Blob([MOC_BYTES]) },
    ]
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.equal(error.code, ERROR_CODES.INVALID_MODEL3)
      assert.match(error.message, /不安全/)
      return true
    })
  }

  // Unsafe entries passed directly are ignored; a valid model still imports.
  {
    const validFiles = markTree()
    const entries = [
      { path: '../evil/Mark.model3.json', blob: new Blob([JSON.stringify(markModel())]) },
      { path: '__MACOSX/._Mark.moc3', blob: new Blob([MOC_BYTES]) },
      { path: '/absolute/model3.json', blob: new Blob([JSON.stringify(markModel())]) },
      { path: 'C:\\evil\\Mark.model3.json', blob: new Blob([JSON.stringify(markModel())]) },
      { path: 'http://evil.example/Mark.model3.json', blob: new Blob([JSON.stringify(markModel())]) },
      ...Object.entries(validFiles).map(([path, content]) => ({
        path,
        blob: new Blob([toBytes(content)]),
      })),
    ]
    const result = await normalizeModelEntries(entries)
    assert.equal(result.name, 'Mark')
    assertSafeOutput(result)
    assert.ok(!result.files.some(file => /evil|absolute|__MACOSX/.test(file.path)))
    assert.equal(result.fileCount, 8)
  }

  // Unsafe optional references are dropped with warnings, not fatal.
  {
    const model = markModel({ refs: { Physics: '../shared/physics.json', Pose: 'http://example.com/pose.json' } })
    const { entries } = await entriesFromTree(markTree({ model }))
    const result = await normalizeModelEntries(entries)
    assertSafeOutput(result)
    const settings = await readSettings(result)
    assert.equal('Physics' in settings.FileReferences, false)
    assert.equal('Pose' in settings.FileReferences, false)
    const warningText = result.warnings.join('\n')
    assert.ok(warningText.includes('../shared/physics.json'))
    assert.ok(warningText.includes('http://example.com/pose.json'))
    assertFileLoaderCompatible(result, settings)
  }

  // A `..` that stays inside the model root is lexically resolved and allowed.
  {
    const model = markModel({ refs: { Physics: 'sub/../Mark.physics3.json' } })
    const { entries } = await entriesFromTree(markTree({ model }))
    const result = await normalizeModelEntries(entries)
    const settings = await readSettings(result)
    assert.equal(settings.FileReferences.Physics, 'Mark.physics3.json')
    assert.deepEqual(result.warnings, [])
  }

  // Backslash entry paths are normalized to POSIX paths.
  {
    const model = { Version: 3, FileReferences: { Moc: 'm.moc3', Textures: ['t.png'] } }
    const entries = [
      { path: 'Win\\Mark.model3.json', blob: new Blob([JSON.stringify(model)]) },
      { path: 'Win\\m.moc3', blob: new Blob([MOC_BYTES]) },
      { path: 'Win\\t.png', blob: new Blob([PNG_BYTES]) },
    ]
    const result = await normalizeModelEntries(entries)
    assert.equal(result.name, 'Win')
    assert.equal(result.modelFile, 'Mark.model3.json')
    assert.deepEqual(result.files.map(file => file.path), ['Mark.model3.json', 'm.moc3', 't.png'])
    assertSafeOutput(result)
  }

  // Settings references may use "./" and backslashes; both are normalized and
  // rewritten to the safe output paths.
  {
    const model = {
      Version: 3,
      FileReferences: {
        Moc: '.\\moc\\Mark.moc3',
        Textures: ['tex\\texture.png'],
        Physics: './Mark.physics3.json',
      },
    }
    const files = {
      'Mark/Mark.model3.json': JSON.stringify(model),
      'Mark/moc/Mark.moc3': MOC_BYTES,
      'Mark/tex/texture.png': PNG_BYTES,
      'Mark/Mark.physics3.json': JSON_BYTES,
    }
    const { entries } = await entriesFromTree(files)
    const result = await normalizeModelEntries(entries)
    assert.deepEqual(result.warnings, [])
    assertSafeOutput(result)
    const settings = await readSettings(result)
    assert.equal(settings.FileReferences.Moc, 'moc/Mark.moc3')
    assert.deepEqual(settings.FileReferences.Textures, ['tex/texture.png'])
    assert.equal(settings.FileReferences.Physics, 'Mark.physics3.json')
    assertModelRefsResolve(result, settings)
    assertFileLoaderCompatible(result, settings)
  }
})

// ---------------------------------------------------------------------------
// Multiple candidates
// ---------------------------------------------------------------------------

test('candidate selection skips unusable settings and prefers shallow directories', async () => {
  const badModel = { Version: 3, FileReferences: { Moc: 'Bad.moc3', Textures: ['bad.png'] } }
  const goodModel = { Version: 3, FileReferences: { Moc: 'Good.moc3', Textures: ['good.png'] } }

  // "Bad" sorts before "Good" at the same depth, but its moc is missing, so
  // the valid deeper candidate is selected.
  {
    const files = {
      'Bad/Bad.model3.json': JSON.stringify(badModel),
      'Bad/bad.png': PNG_BYTES,
      'Good/Good.model3.json': JSON.stringify(goodModel),
      'Good/Good.moc3': MOC_BYTES,
      'Good/good.png': PNG_BYTES,
    }
    const { entries } = await entriesFromTree(files)
    const result = await normalizeModelEntries(entries)
    assert.equal(result.name, 'Good')
    assert.equal(result.modelFile, 'Good.model3.json')
    assertSafeOutput(result)
    assert.deepEqual(result.files.map(file => file.path).sort(), ['Good.model3.json', 'Good.moc3', 'good.png'].sort())
    assert.ok(!result.files.some(file => file.path.includes('Bad')))
  }

  // A malformed shallow candidate is skipped in favour of a valid one.
  {
    const zModel = { Version: 3, FileReferences: { Moc: 'Z.moc3', Textures: ['good.png'] } }
    const files = {
      'A/A.model3.json': '{broken json',
      'A/A.moc3': MOC_BYTES,
      'Z/Z.model3.json': JSON.stringify(zModel),
      'Z/Z.moc3': MOC_BYTES,
      'Z/good.png': PNG_BYTES,
    }
    const { entries } = await entriesFromTree(files)
    const result = await normalizeModelEntries(entries)
    assert.equal(result.name, 'Z')
    assert.equal(result.modelFile, 'Z.model3.json')
    assertFileLoaderCompatible(result, await readSettings(result))
  }

  // A valid root-level settings file beats a valid nested one even when the
  // nested file name sorts earlier.
  {
    const rootModel = { Version: 3, FileReferences: { Moc: 'Root.moc3', Textures: ['root.png'] } }
    const nestedModel = { Version: 3, FileReferences: { Moc: 'Nested.moc3', Textures: ['nested.png'] } }
    const files = {
      'nested/Nested.model3.json': JSON.stringify(nestedModel),
      'nested/Nested.moc3': MOC_BYTES,
      'nested/nested.png': PNG_BYTES,
      'Root.model3.json': JSON.stringify(rootModel),
      'Root.moc3': MOC_BYTES,
      'root.png': PNG_BYTES,
    }
    const { entries } = await entriesFromTree(files)
    const result = await normalizeModelEntries(entries)
    assert.equal(result.name, 'Root')
    assert.equal(result.modelFile, 'Root.model3.json')
    assert.deepEqual(result.files.map(file => file.path).sort(), ['Root.moc3', 'Root.model3.json', 'root.png'].sort())
  }

  // Same depth: sort by settings base name (Alpha < Zeta), not full path.
  {
    const alphaModel = { Version: 3, FileReferences: { Moc: 'Alpha.moc3', Textures: ['a.png'] } }
    const zetaModel = { Version: 3, FileReferences: { Moc: 'Zeta.moc3', Textures: ['z.png'] } }
    const files = {
      'Z/Alpha.model3.json': JSON.stringify(alphaModel),
      'Z/Alpha.moc3': MOC_BYTES,
      'Z/a.png': PNG_BYTES,
      'A/Zeta.model3.json': JSON.stringify(zetaModel),
      'A/Zeta.moc3': MOC_BYTES,
      'A/z.png': PNG_BYTES,
    }
    const { entries } = await entriesFromTree(files)
    const result = await normalizeModelEntries(entries, { fallbackName: 'Alpha' })
    assert.equal(result.name, 'Alpha')
    assert.equal(result.modelFile, 'Alpha.model3.json')
    assert.deepEqual(result.files.map(file => file.path).sort(), ['Alpha.moc3', 'Alpha.model3.json', 'a.png'].sort())
  }

  // All candidates unusable: report the first (shallowest / lexicographic)
  // candidate's error.
  {
    const files = {
      'Bad/Bad.model3.json': JSON.stringify(badModel),
      'Bad/bad.png': PNG_BYTES,
      'Good/Good.model3.json': '{broken',
    }
    const { entries } = await entriesFromTree(files)
    await assert.rejects(normalizeModelEntries(entries), error => {
      assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED)
      assert.match(error.message, /Bad\.moc3/)
      return true
    })
  }
})

// ---------------------------------------------------------------------------
// ZIP import
// ---------------------------------------------------------------------------

test('entriesFromZip extracts a Mark zip, skips junk/traversal entries and normalizes', async () => {
  const model = markModel()
  const tarBytes = {
    Mark: {
      'Mark.model3.json': strToU8(JSON.stringify(model)),
      'Mark.moc3': toBytes(MOC_BYTES),
      'Mark.2048': { 'texture_00.png': toBytes(PNG_BYTES) },
      'Mark.physics3.json': toBytes(JSON_BYTES),
      'Mark.userdata3.json': toBytes(JSON_BYTES),
      'Mark.cdi3.json': toBytes(JSON_BYTES),
      motions: {
        'mark_m01.motion3.json': toBytes(JSON_BYTES),
        'mark_m02.motion3.json': toBytes(JSON_BYTES),
      },
      '.DS_Store': strToU8('junk'),
      'Thumbs.db': strToU8('junk'),
      '._Mark.model3.json': strToU8('appledouble'),
      'notes.txt': strToU8('unreferenced'),
    },
    '__MACOSX': {
      Mark: { '._Mark.model3.json': strToU8('junk') },
    },
    '../evil.txt': strToU8('traversal'),
    '/abs.txt': strToU8('absolute'),
    'C:/drive.txt': strToU8('drive'),
    'http://evil.example/x.txt': strToU8('url'),
  }
  const zipBytes = zipSync(tarBytes)
  assert.ok(zipBytes instanceof Uint8Array)
  assert.ok(Object.keys(unzipSync(zipBytes)).includes('Mark/'), 'fixture should contain directory entries')

  const { entries, nameHint } = await entriesFromZip(toArrayBuffer(zipBytes), 'Mark.zip')
  assert.equal(nameHint, 'Mark')
  const paths = entries.map(entry => entry.path)
  assert.ok(paths.includes('Mark/Mark.model3.json'))
  assert.ok(paths.includes('Mark/notes.txt'))
  assert.ok(paths.includes('Mark/Mark.2048/texture_00.png'))
  assert.ok(!paths.some(path => path.includes('__MACOSX') || path.endsWith('/')))
  assert.ok(!paths.some(path => path.split('/').some(segment => /^\.DS_Store$|^Thumbs\.db$|^\._/.test(segment))))
  assert.ok(!paths.some(path => /\.\.\/|^\/|^C:|^http/.test(path)))
  assert.ok(entries.every(entry => entry.blob instanceof Blob))
  assert.equal(entries.find(entry => entry.path === 'Mark/Mark.2048/texture_00.png').blob.type, 'image/png')
  assert.equal(entries.find(entry => entry.path === 'Mark/Mark.model3.json').blob.type, 'application/json')
  assert.deepEqual(new Uint8Array(await entries.find(entry => entry.path === 'Mark/Mark.moc3').blob.arrayBuffer()), MOC_BYTES)

  // The UI passes the zip name hint as fallbackName.
  const result = await normalizeModelEntries(entries, { fallbackName: nameHint })
  assert.equal(result.name, 'Mark')
  assert.equal(result.modelFile, 'Mark.model3.json')
  assertSafeOutput(result)
  assert.deepEqual(result.files.map(file => file.path).sort(), [
    'Mark.2048/texture_00.png',
    'Mark.cdi3.json',
    'Mark.model3.json',
    'Mark.moc3',
    'Mark.physics3.json',
    'Mark.userdata3.json',
    'motions/mark_m01.motion3.json',
    'motions/mark_m02.motion3.json',
  ].sort())
  assert.ok(!result.files.some(file => file.path.includes('notes')))
  const settings = await readSettings(result)
  assertModelRefsResolve(result, settings)
  assertFileLoaderCompatible(result, settings)
  assert.deepEqual(result.warnings, [])

  // Name hint from a nested/path-like zip name.
  const renamed = await entriesFromZip(zipBytes, 'C:\\downloads\\Mark (1).ZIP')
  assert.equal(renamed.nameHint, 'Mark (1)')

  // Without a zip name there is no hint; normalization falls back to the model
  // root directory name.
  const anonymous = await entriesFromZip(toArrayBuffer(zipBytes))
  assert.equal(anonymous.nameHint, '')
  const anonymousResult = await normalizeModelEntries(anonymous.entries)
  assert.equal(anonymousResult.name, 'Mark')
  assert.equal(anonymousResult.modelFile, 'Mark.model3.json')
})

test('entriesFromZip supports flat models at the archive root and derives name', async () => {
  const model = { Version: 3, FileReferences: { Moc: 'Mark.moc3', Textures: ['tex.png'] } }
  const zipBytes = makeZip({
    'Mark.model3.json': JSON.stringify(model),
    'Mark.moc3': MOC_BYTES,
    'tex.png': PNG_BYTES,
  })
  const { entries, nameHint } = await entriesFromZip(toArrayBuffer(zipBytes), 'my-model.zip')
  assert.equal(nameHint, 'my-model')
  assert.deepEqual(entries.map(entry => entry.path).sort(), ['Mark.moc3', 'Mark.model3.json', 'tex.png'])
  const result = await normalizeModelEntries(entries)
  assert.equal(result.name, 'Mark')
  assert.equal(result.modelFile, 'Mark.model3.json')
  assertSafeOutput(result)
  assert.deepEqual(result.files.map(file => file.path), ['Mark.model3.json', 'Mark.moc3', 'tex.png'])
  assertFileLoaderCompatible(result, await readSettings(result))
})

test('entriesFromZip enforces the uncompressed size limit', async () => {
  assert.equal(DEFAULT_MAX_BYTES, 80 * 1024 * 1024)
  // 1 MB of zeros compresses to a tiny deflate stream; the limit must be
  // checked against the uncompressed size, not the archive size.
  const zipBytes = makeZip({ 'Mark/big.bin': new Uint8Array(1024 * 1024) })
  assert.ok(zipBytes.length < 100 * 1024, `fixture should compress well, got ${zipBytes.length}`)
  await assert.rejects(entriesFromZip(toArrayBuffer(zipBytes), 'big.zip', { maxBytes: 128 * 1024 }), error => {
    assert.ok(error instanceof Error)
    assert.equal(error.code, ERROR_CODES.ZIP_TOO_LARGE)
    assert.match(error.message, /超过上限/)
    assert.match(error.message, /128 KB/)
    return true
  })

  // A tiny archive within the limit succeeds.
  const smallZip = makeZip({ 'Mark/small.txt': 'hello' })
  const { entries } = await entriesFromZip(toArrayBuffer(smallZip), 'small.zip', { maxBytes: 1024 })
  assert.equal(entries.length, 1)
  assert.equal(entries[0].path, 'Mark/small.txt')

  // Numeric shorthand for options is accepted as well.
  await assert.rejects(entriesFromZip(toArrayBuffer(zipBytes), 'big.zip', 2048), error => {
    assert.equal(error.code, ERROR_CODES.ZIP_TOO_LARGE)
    return true
  })
  // Invalid limits are rejected as unsupported input.
  await assert.rejects(entriesFromZip(toArrayBuffer(smallZip), 'small.zip', { maxBytes: 0 }), error => {
    assert.equal(error.code, ERROR_CODES.UNSUPPORTED_INPUT)
    return true
  })
})

test('entriesFromZip reports empty, junk-only and corrupt archives with readable errors', async () => {
  await assert.rejects(entriesFromZip(new ArrayBuffer(0), 'empty.zip'), error => {
    assert.equal(error.code, ERROR_CODES.EMPTY_INPUT)
    assert.match(error.message, /ZIP/)
    return true
  })

  // A valid but empty archive has no usable files.
  const emptyZip = toArrayBuffer(zipSync({}))
  await assert.rejects(entriesFromZip(emptyZip, 'empty.zip'), error => {
    assert.equal(error.code, ERROR_CODES.EMPTY_INPUT)
    return true
  })

  // Junk and traversal entries only.
  const junkZip = toArrayBuffer(makeZip({
    '__MACOSX/._x': 'junk',
    '.DS_Store': 'junk',
    'Thumbs.db': 'junk',
    '../evil.txt': 'traversal',
    '/abs.txt': 'absolute',
  }))
  await assert.rejects(entriesFromZip(junkZip, 'junk.zip'), error => {
    assert.equal(error.code, ERROR_CODES.EMPTY_INPUT)
    assert.match(error.message, /没有可用/)
    return true
  })

  // Not a zip at all.
  await assert.rejects(entriesFromZip(new Uint8Array([1, 2, 3, 4, 5]).buffer, 'broken.zip'), error => {
    assert.equal(error.code, ERROR_CODES.UNSUPPORTED_INPUT)
    assert.match(error.message, /broken\.zip/)
    assert.match(error.message, /ZIP/)
    return true
  })
  await assert.rejects(entriesFromZip(null, 'bad.zip'), error => {
    assert.equal(error.code, ERROR_CODES.UNSUPPORTED_INPUT)
    return true
  })
  // Uint8Array input (not just ArrayBuffer) is accepted.
  const zipBytes = makeZip({ 'Mark/a.txt': 'hello' })
  const fromView = await entriesFromZip(zipBytes, 'view.zip')
  assert.deepEqual(fromView.entries.map(entry => entry.path), ['Mark/a.txt'])
})
