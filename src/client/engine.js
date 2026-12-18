/**
 * Live2D pet rendering engine.
 *
 * `PetEngine` wraps a transparent PIXI.Application and a Cubism 4
 * pixi-live2d-display model for the DSH browser UI. It owns every imperative
 * detail the React layer should not have to care about: WebGL/Pixi
 * bootstrapping, building `File` objects for pixi-live2d-display's FileLoader,
 * fitting the visible drawable bounds into the canvas, cursor gaze tracking,
 * tap interactions, pausing, and complete teardown.
 *
 * Browser only. All dependencies are bundled into the client module; no CDN,
 * eval, or network request is used (model data is supplied as Blobs).
 */

// pixi-live2d-display/cubism4 checks `window.Live2DCubismCore` at module
// evaluation time and throws when it is missing. ES modules evaluate their
// dependencies in import order, so the generated core wrapper (which assigns
// `globalThis.Live2DCubismCore` synchronously) must come first.
import '../generated/core.js'
import { Application, UPDATE_PRIORITY, utils } from 'pixi.js'
import { FileLoader, Live2DModel } from 'pixi-live2d-display/cubism4'

const LOG_PREFIX = '[live2d-mate]'

/** Fraction of the canvas kept clear on every side when fitting a model. */
const FIT_PADDING = 0.04

/** Rendering resolution is capped at 2x to bound GPU memory on HiDPI screens. */
const MAX_DEVICE_PIXEL_RATIO = 2

const DEFAULT_MAX_FPS = 60
const FALLBACK_CANVAS_SIZE = 240

/** Chance that a tap also triggers a random expression when the model has any. */
const EXPRESSION_PROBABILITY = 0.25

/** Upper bound on motion groups attempted for a single interaction. */
const MAX_MOTION_ATTEMPTS = 3

const IDLE_GROUP_FALLBACK = 'Idle'

/** Error codes surfaced as `error.code` so the UI can localize known failures. */
export const ENGINE_ERROR_CODES = Object.freeze({
  NO_CANVAS: 'ENGINE_NO_CANVAS',
  WEBGL_UNAVAILABLE: 'WEBGL_UNAVAILABLE',
  PIXI_INIT_FAILED: 'PIXI_INIT_FAILED',
  ENGINE_DESTROYED: 'ENGINE_DESTROYED',
  MODEL_INPUT_INVALID: 'MODEL_INPUT_INVALID',
  MODEL_NOT_FOUND: 'MODEL_NOT_FOUND',
  MISSING_REQUIRED: 'MISSING_REQUIRED',
  INVALID_MODEL3: 'INVALID_MODEL3',
  MODEL_LOAD_FAILED: 'MODEL_LOAD_FAILED',
})

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function logWarn(message, error) {
  try {
    const console = globalThis.console
    if (console === undefined || console === null || typeof console.warn !== 'function') return
    if (error === undefined) console.warn(`${LOG_PREFIX} ${message}`)
    else console.warn(`${LOG_PREFIX} ${message}`, error)
  } catch {
    // Logging must never break the engine.
  }
}

function errorMessageOf(error) {
  if (error === null || error === undefined) return ''
  if (typeof error === 'string') return error
  if (typeof error.message === 'string') return error.message
  try {
    return String(error)
  } catch {
    return ''
  }
}

function createEngineError(code, message, cause) {
  const error = new Error(message)
  error.name = 'PetEngineError'
  error.code = code
  if (cause !== undefined) {
    try {
      error.cause = cause
    } catch {
      // Older engines may not allow extending Error; the message is enough.
    }
  }
  return error
}

function engineDestroyedError() {
  return createEngineError(
    ENGINE_ERROR_CODES.ENGINE_DESTROYED,
    'Live2D 引擎已销毁，请使用新的 canvas 重新创建桌宠。',
  )
}

function positiveNumber(...values) {
  for (const value of values) {
    const number = Number(value)
    if (Number.isFinite(number) && number > 0) return number
  }
  return 0
}

function normalizeDimension(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return null
  return Math.max(1, Math.round(number))
}

function normalizeMaxFPS(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 1) return DEFAULT_MAX_FPS
  return Math.min(240, Math.max(1, Math.round(number)))
}

function normalizeModelName(name) {
  if (typeof name !== 'string') return null
  const trimmed = name.trim()
  return trimmed === '' ? null : trimmed
}

function isCanvasLike(value) {
  return value !== null
    && typeof value === 'object'
    && typeof value.getContext === 'function'
    && typeof value.getBoundingClientRect === 'function'
}

function isBlobLike(value) {
  if (value === null || typeof value !== 'object') return false
  if (typeof Blob === 'function' && value instanceof Blob) return true
  return typeof value.size === 'number'
    && typeof value.type === 'string'
    && typeof value.slice === 'function'
}

function resolveDevicePixelRatio() {
  try {
    const ratio = Number(globalThis.devicePixelRatio)
    if (Number.isFinite(ratio) && ratio > 0) return ratio
  } catch {
    // Ignore inaccessible globals.
  }
  return 1
}

function detectWebGLSupport() {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false
    if (typeof WebGLRenderingContext === 'undefined' && typeof WebGL2RenderingContext === 'undefined') return false
    const probe = document.createElement('canvas')
    if (probe === null || typeof probe.getContext !== 'function') return false
    const gl = probe.getContext('webgl2')
      || probe.getContext('webgl')
      || probe.getContext('experimental-webgl')
    if (!gl) return false
    const loseContext = gl.getExtension('WEBGL_lose_context')
    if (loseContext && typeof loseContext.loseContext === 'function') loseContext.loseContext()
    return true
  } catch {
    return false
  }
}

// The bundled Cubism Core initializes its embedded WASM asynchronously: right
// after module evaluation `Live2DCubismCore.Version` exists, but the runtime is
// only usable a few microtasks later. `Live2DModel.from()` starts the Cubism
// framework on its first call and reads the core version synchronously, so a
// load issued in the same tick as module evaluation would fail. Poll the
// version until the runtime is actually ready (normally < 10 ms).
let cubismCoreReady = false

async function ensureCubismCoreReady(timeoutMs = 2000) {
  if (cubismCoreReady) return true
  const core = globalThis.Live2DCubismCore
  if (core === null || core === undefined || typeof core.Version?.csmGetVersion !== 'function') return false
  const probe = () => {
    try {
      const version = core.Version.csmGetVersion()
      return typeof version === 'number' && Number.isFinite(version)
    } catch {
      return false
    }
  }
  if (probe()) {
    cubismCoreReady = true
    return true
  }
  if (typeof setTimeout !== 'function') return false
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 10))
    if (probe()) {
      cubismCoreReady = true
      return true
    }
  }
  return false
}

// ---------------------------------------------------------------------------
// Model file preparation
// ---------------------------------------------------------------------------

function normalizeEntryPath(rawPath) {
  let path = rawPath.replace(/\\/g, '/')
  while (path.startsWith('./')) path = path.slice(2)
  return path
}

/**
 * Convert `{ path, blob }` entries into `File` objects with `webkitRelativePath`,
 * which is how pixi-live2d-display's FileLoader locates the model resources.
 * Paths are expected to be normalized relative paths from model-import.
 *
 * @param {unknown} entries
 * @returns {File[]}
 */
function buildModelFiles(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw createEngineError(ENGINE_ERROR_CODES.MODEL_INPUT_INVALID, '无法加载模型：没有提供模型文件。')
  }
  if (typeof File !== 'function') {
    throw createEngineError(ENGINE_ERROR_CODES.MODEL_INPUT_INVALID, '无法加载模型：当前环境不支持 File API。')
  }
  const files = []
  for (const entry of entries) {
    if (
      entry === null
      || typeof entry !== 'object'
      || typeof entry.path !== 'string'
      || entry.path === ''
      || !isBlobLike(entry.blob)
    ) {
      throw createEngineError(ENGINE_ERROR_CODES.MODEL_INPUT_INVALID, '无法加载模型：模型文件列表格式无效。')
    }
    const path = normalizeEntryPath(entry.path)
    const name = path.slice(path.lastIndexOf('/') + 1)
    if (
      path === ''
      || path.startsWith('/')
      || path.split('/').includes('..')
      || name === ''
    ) {
      throw createEngineError(ENGINE_ERROR_CODES.MODEL_INPUT_INVALID, '无法加载模型：模型文件路径必须是安全的相对路径。')
    }
    let file
    try {
      file = new File([entry.blob], name, {
        type: typeof entry.blob.type === 'string' ? entry.blob.type : '',
      })
      Object.defineProperty(file, 'webkitRelativePath', { value: path, configurable: true })
    } catch (error) {
      throw createEngineError(
        ENGINE_ERROR_CODES.MODEL_INPUT_INVALID,
        `无法加载模型：无法创建模型文件「${name}」。`,
        error,
      )
    }
    files.push(file)
  }
  return files
}

// ---------------------------------------------------------------------------
// Visible-bounds measurement and canvas fitting (pure helpers, unit-testable)
// ---------------------------------------------------------------------------

/**
 * @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Bounds
 */

function normalizeMatrix(matrix) {
  if (matrix !== null && typeof matrix === 'object') {
    const a = Number(matrix.a)
    const b = Number(matrix.b)
    const c = Number(matrix.c)
    const d = Number(matrix.d)
    const tx = Number(matrix.tx)
    const ty = Number(matrix.ty)
    if ([a, b, c, d, tx, ty].every(Number.isFinite)) return { a, b, c, d, tx, ty }
  }
  return { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }
}

/**
 * Compute the axis-aligned union of drawable vertices after applying a 2D affine
 * matrix. Cubism 4 returns drawable vertices in "model canvas" coordinates
 * (already scaled by pixelsPerUnit and centered); `localTransform` maps them
 * into the Live2DModel's local coordinate space. Non-finite vertices (which
 * some moc3 files contain for unused drawables) are ignored.
 *
 * @param {Iterable<ArrayLike<number>>} vertexArrays - Flat `[x0, y0, x1, y1, ...]` lists.
 * @param {{ a?: number, b?: number, c?: number, d?: number, tx?: number, ty?: number } | null} [matrix]
 * @returns {Bounds | null} `null` when no finite vertex exists or the result is degenerate.
 */
export function boundsFromVertices(vertexArrays, matrix = null) {
  if (vertexArrays === null || vertexArrays === undefined) return null
  if (typeof vertexArrays[Symbol.iterator] !== 'function') return null
  const m = normalizeMatrix(matrix)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const vertices of vertexArrays) {
    if (vertices === null || vertices === undefined || typeof vertices.length !== 'number') continue
    for (let index = 0; index + 1 < vertices.length; index += 2) {
      const x = Number(vertices[index])
      const y = Number(vertices[index + 1])
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      const px = m.a * x + m.c * y + m.tx
      const py = m.b * x + m.d * y + m.ty
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue
      if (px < minX) minX = px
      if (px > maxX) maxX = px
      if (py < minY) minY = py
      if (py > maxY) maxY = py
    }
  }
  if (!(minX <= maxX) || !(minY <= maxY)) return null
  return { minX, minY, maxX, maxY }
}

/**
 * Compute the scale and position that fit a model's visible bounds into a
 * viewport: horizontally centered, bottom aligned with padding, and uniformly
 * scaled so the visible bounds never exceed the padded box.
 *
 * @param {Bounds | null} bounds - Visible bounds in model local space.
 * @param {number} viewWidth - Viewport width in CSS pixels.
 * @param {number} viewHeight - Viewport height in CSS pixels.
 * @param {number} [padding=0.04] - Fraction kept clear on each side.
 * @returns {{ scale: number, x: number, y: number, width: number, height: number } | null}
 */
export function computeFitTransform(bounds, viewWidth, viewHeight, padding = FIT_PADDING) {
  if (bounds === null || bounds === undefined || typeof bounds !== 'object') return null
  const width = Number(viewWidth)
  const height = Number(viewHeight)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  const minX = Number(bounds.minX)
  const minY = Number(bounds.minY)
  const maxX = Number(bounds.maxX)
  const maxY = Number(bounds.maxY)
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null
  const visibleWidth = maxX - minX
  const visibleHeight = maxY - minY
  if (!(visibleWidth > 0) || !(visibleHeight > 0)) return null

  const rawPadding = Number(padding)
  const safePadding = Number.isFinite(rawPadding)
    ? Math.min(0.45, Math.max(0, rawPadding))
    : FIT_PADDING
  const availableWidth = width * (1 - 2 * safePadding)
  const availableHeight = height * (1 - 2 * safePadding)
  if (!(availableWidth > 0) || !(availableHeight > 0)) return null

  const scale = Math.min(availableWidth / visibleWidth, availableHeight / visibleHeight)
  if (!Number.isFinite(scale) || scale <= 0) return null

  // model.position is the world position of the model's local origin, so the
  // origin shifts to keep the visible bounds centered and bottom aligned.
  const x = width / 2 - scale * (minX + maxX) / 2
  const y = height * (1 - safePadding) - scale * maxY
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null

  return {
    scale,
    x,
    y,
    width: scale * visibleWidth,
    height: scale * visibleHeight,
  }
}

/**
 * Measure the visible bounds of a pixi-live2d-display internal model.
 *
 * Cubism 4's `getDrawableVertices` already applies pixelsPerUnit and the canvas
 * centering offset; applying `localTransform` afterwards yields bounds in the
 * Live2DModel container's local coordinate space. Drawables that fail or yield
 * only non-finite coordinates are skipped.
 *
 * @param {any} internalModel - A pixi-live2d-display InternalModel implementation.
 * @returns {Bounds | null} `null` if no usable geometry was found.
 */
export function measureVisibleBounds(internalModel) {
  if (internalModel === null || internalModel === undefined || typeof internalModel !== 'object') return null
  let ids = []
  try {
    const rawIds = typeof internalModel.getDrawableIDs === 'function' ? internalModel.getDrawableIDs() : []
    if (Array.isArray(rawIds)) ids = rawIds
  } catch (error) {
    logWarn('读取 drawable 列表失败，将回退到模型/画布尺寸。', error)
  }
  const vertexSets = []
  for (const id of ids) {
    try {
      const vertices = internalModel.getDrawableVertices(id)
      if (vertices !== null && vertices !== undefined && typeof vertices.length === 'number' && vertices.length >= 2) {
        vertexSets.push(vertices)
      }
    } catch {
      // Unusual models can reference drawables that are absent; skip them.
    }
  }
  if (vertexSets.length === 0) return null
  return boundsFromVertices(vertexSets, internalModel.localTransform ?? null)
}

// ---------------------------------------------------------------------------
// Motion / expression metadata helpers (pure, unit-testable)
// ---------------------------------------------------------------------------

/**
 * List motion group names that actually define at least one motion.
 *
 * @param {Record<string, unknown> | null | undefined} definitions - `motionManager.definitions`.
 * @returns {string[]}
 */
export function listMotionGroups(definitions) {
  if (definitions === null || definitions === undefined || typeof definitions !== 'object') return []
  const groups = []
  for (const [group, motions] of Object.entries(definitions)) {
    if (Array.isArray(motions) && motions.length > 0) groups.push(group)
  }
  return groups
}

function expressionNameAt(definitions, index) {
  if (!Array.isArray(definitions) || index < 0 || index >= definitions.length) return null
  const definition = definitions[index]
  if (definition !== null && typeof definition === 'object') {
    if (typeof definition.Name === 'string' && definition.Name.trim() !== '') return definition.Name.trim()
    if (typeof definition.File === 'string' && definition.File.trim() !== '') return definition.File.trim()
  }
  return `expression-${index + 1}`
}

/**
 * List human-readable expression names, falling back to the file path or index.
 *
 * @param {Array<{ Name?: string, File?: string }> | null | undefined} definitions
 * @returns {string[]}
 */
export function listExpressionNames(definitions) {
  if (!Array.isArray(definitions)) return []
  const names = []
  for (let index = 0; index < definitions.length; index += 1) {
    names.push(expressionNameAt(definitions, index) ?? `expression-${index + 1}`)
  }
  return names
}

function isIdleGroupName(group, idleGroup) {
  return group === idleGroup || group.toLowerCase() === 'idle'
}

function shuffle(items, random) {
  const list = items.slice()
  for (let index = list.length - 1; index > 0; index -= 1) {
    const raw = Number(random())
    const unit = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0
    const swapIndex = Math.min(index, Math.floor(unit * (index + 1)))
    const current = list[index]
    list[index] = list[swapIndex]
    list[swapIndex] = current
  }
  return list
}

/**
 * Build an ordered list of motion groups to try for an interaction.
 *
 * Priority:
 *   1. When a hit area was clicked: groups whose name contains (or is contained
 *      in) a hit-area name, e.g. hit area `Body` -> group `TapBody`.
 *   2. When a hit area was clicked: groups whose name contains `tap` or `touch`.
 *   3. Random non-idle groups (also the first choice when nothing was hit).
 *   4. Idle groups as the final fallback, so tapping a model that only has
 *      idle motions still plays something.
 *
 * @param {Record<string, unknown> | null | undefined} definitions - `motionManager.definitions`.
 * @param {{ hitAreas?: string[], idleGroup?: string, random?: () => number }} [options]
 * @returns {string[]} Ordered, de-duplicated group names.
 */
export function buildMotionCandidates(definitions, options = {}) {
  const hitAreas = Array.isArray(options.hitAreas)
    ? options.hitAreas.filter(name => typeof name === 'string' && name.trim() !== '')
    : []
  const idleGroup = typeof options.idleGroup === 'string' && options.idleGroup !== ''
    ? options.idleGroup
    : IDLE_GROUP_FALLBACK
  const random = typeof options.random === 'function' ? options.random : Math.random
  const groups = listMotionGroups(definitions)
  if (groups.length === 0) return []

  const idleGroups = groups.filter(group => isIdleGroupName(group, idleGroup))
  const nonIdleGroups = groups.filter(group => !isIdleGroupName(group, idleGroup))
  const candidates = []
  const seen = new Set()
  const add = (group) => {
    if (seen.has(group)) return
    seen.add(group)
    candidates.push(group)
  }

  if (hitAreas.length > 0) {
    const normalizedHitAreas = hitAreas
      .map(name => name.trim().toLowerCase())
      .filter(name => name !== '')
    // 1. Hit-area-specific groups. Preserve hit-area order for predictability.
    for (const hitArea of normalizedHitAreas) {
      for (const group of nonIdleGroups) {
        const normalizedGroup = group.toLowerCase()
        if (normalizedGroup.includes(hitArea) || hitArea.includes(normalizedGroup)) add(group)
      }
    }
    // 2. Generic tap/touch groups.
    for (const group of shuffle(nonIdleGroups.filter(group => /tap|touch/i.test(group)), random)) {
      add(group)
    }
  }

  // 3. Any non-idle group in random order.
  for (const group of shuffle(nonIdleGroups, random)) add(group)
  // 4. Idle groups are the last resort.
  for (const group of shuffle(idleGroups, random)) add(group)
  return candidates
}

// ---------------------------------------------------------------------------
// Object URL lifecycle for failed loads
// ---------------------------------------------------------------------------

// pixi-live2d-display 0.4.0's FileLoader creates blob object URLs itself and
// only revokes them when the internal model is destroyed. When
// `Live2DModel.from()` rejects before an internal model exists (invalid moc,
// texture decode error, ...), nothing would release those URLs. While a load is
// in flight we wrap `URL.createObjectURL` just long enough to remember the URLs
// minted from our own File instances, and revoke them on failure. The wrapper is
// ref-counted so concurrent loads in different engine instances do not clobber
// each other. Successful loads are never touched here: destroying the model
// triggers FileLoader's own cleanup, matching the library's contract.

const activeUrlSessions = new Set()
let trackedUrlApi = null
let originalCreateObjectURL = null

function beginObjectURLTracking(files) {
  const session = { files: new Set(files), urls: new Set() }
  const urlApi = globalThis.URL
  if (urlApi === null || urlApi === undefined || typeof urlApi.createObjectURL !== 'function') {
    return { urls: session.urls, release() {} }
  }
  if (activeUrlSessions.size === 0) {
    try {
      originalCreateObjectURL = urlApi.createObjectURL
      urlApi.createObjectURL = function trackedCreateObjectURL(object) {
        const url = originalCreateObjectURL.call(urlApi, object)
        for (const active of activeUrlSessions) {
          if (active.files.has(object)) active.urls.add(url)
        }
        return url
      }
      trackedUrlApi = urlApi
    } catch {
      originalCreateObjectURL = null
      trackedUrlApi = null
      return { urls: session.urls, release() {} }
    }
  }
  activeUrlSessions.add(session)
  return {
    urls: session.urls,
    release() {
      activeUrlSessions.delete(session)
      if (activeUrlSessions.size === 0 && trackedUrlApi !== null && originalCreateObjectURL !== null) {
        const api = trackedUrlApi
        const original = originalCreateObjectURL
        trackedUrlApi = null
        originalCreateObjectURL = null
        try {
          api.createObjectURL = original
        } catch {
          // If restoring fails the wrapper stays harmless; it only records URLs.
        }
      }
    },
  }
}

function releaseCachedTexture(url) {
  try {
    const texture = utils.TextureCache?.[url]
    if (texture && !texture.destroyed) {
      try {
        texture.destroy(true)
      } catch {
        // Best effort texture cleanup.
      }
    }
  } catch {
    // Ignore cache access failures.
  }
  try {
    const baseTexture = utils.BaseTextureCache?.[url]
    if (baseTexture && !baseTexture.destroyed) {
      try {
        baseTexture.destroy()
      } catch {
        // Best effort texture cleanup.
      }
    }
  } catch {
    // Ignore cache access failures.
  }
}

function revokeModelObjectURL(url) {
  if (typeof url !== 'string' || url === '') return
  releaseCachedTexture(url)
  try {
    globalThis.URL?.revokeObjectURL?.(url)
  } catch {
    // Already revoked or unavailable.
  }
}

function releaseTrackedObjectURLs(trackedUrls) {
  if (!trackedUrls || trackedUrls.size === 0) return
  const urls = [...trackedUrls]
  for (const url of urls) revokeModelObjectURL(url)
  try {
    const filesMap = FileLoader?.filesMap
    if (filesMap === null || filesMap === undefined || typeof filesMap !== 'object') return
    for (const [settingsURL, resourceURLs] of Object.entries(filesMap)) {
      if (!trackedUrls.has(settingsURL)) continue
      if (resourceURLs !== null && typeof resourceURLs === 'object') {
        for (const resourceURL of Object.values(resourceURLs)) revokeModelObjectURL(resourceURL)
      }
      delete filesMap[settingsURL]
    }
  } catch (error) {
    logWarn('清理 FileLoader 缓存失败。', error)
  }
}

// ---------------------------------------------------------------------------
// Model helpers
// ---------------------------------------------------------------------------

function disposeLive2DModel(model) {
  if (model === null || model === undefined) return
  try {
    if (model.parent) model.parent.removeChild(model)
  } catch (error) {
    logWarn('移除模型节点失败。', error)
  }
  try {
    // `texture: true` + `baseTexture: true` frees the model textures; destroying
    // the internal model also lets FileLoader revoke its blob URLs itself.
    model.destroy({ texture: true, baseTexture: true })
  } catch (error) {
    logWarn('销毁 Live2D 模型失败。', error)
  }
}

function disposeApplication(app) {
  if (app === null || app === undefined) return
  try {
    // Never remove the canvas: it is owned by React. `false` also keeps Pixi
    // from detaching the view from the DOM.
    app.destroy(false, { children: true })
  } catch (error) {
    logWarn('销毁 PIXI 应用失败。', error)
  }
}

function describeModel(internalModel, requestedName) {
  const motionManager = internalModel?.motionManager
  const definitions = motionManager?.definitions !== null && typeof motionManager?.definitions === 'object'
    ? motionManager.definitions
    : {}
  const expressionManager = motionManager?.expressionManager
  const expressionDefinitions = Array.isArray(expressionManager?.definitions)
    ? expressionManager.definitions
    : (Array.isArray(internalModel?.settings?.expressions) ? internalModel.settings.expressions : [])
  let hitAreas = []
  try {
    if (internalModel?.hitAreas !== null && typeof internalModel?.hitAreas === 'object') {
      hitAreas = Object.keys(internalModel.hitAreas)
    }
  } catch {
    hitAreas = []
  }
  const settingsName = typeof internalModel?.settings?.name === 'string'
    ? internalModel.settings.name.trim()
    : ''
  return {
    name: requestedName ?? (settingsName === '' ? 'Live2D 模型' : settingsName),
    motionGroups: listMotionGroups(definitions),
    expressions: listExpressionNames(expressionDefinitions),
    hitAreas,
    width: 0,
    height: 0,
    naturalWidth: 0,
    naturalHeight: 0,
    scale: 1,
  }
}

function normalizeLoadError(modelLabel, error) {
  if (error && typeof error === 'object' && error.name === 'PetEngineError' && typeof error.code === 'string') {
    return error
  }
  const detail = errorMessageOf(error)
  if (/webgl|context lost|context is lost/i.test(detail)) {
    return createEngineError(
      ENGINE_ERROR_CODES.WEBGL_UNAVAILABLE,
      '当前浏览器无法使用 WebGL，Live2D 模型无法显示。',
      error,
    )
  }
  if (/settings file not found/i.test(detail)) {
    return createEngineError(
      ENGINE_ERROR_CODES.MODEL_NOT_FOUND,
      `无法加载模型「${modelLabel}」：没有找到 .model3.json 模型配置文件。`,
      error,
    )
  }
  if (/doesn't exist in given files|does not exist in given files/i.test(detail)) {
    return createEngineError(
      ENGINE_ERROR_CODES.MISSING_REQUIRED,
      `无法加载模型「${modelLabel}」：模型缺少必需文件（${detail}）。`,
      error,
    )
  }
  if (
    error?.name === 'SyntaxError'
    || /invalid json|invalid moc|invalid model|unknown settings|unknown model settings|settings format|settings json/i.test(detail)
  ) {
    return createEngineError(
      ENGINE_ERROR_CODES.INVALID_MODEL3,
      `无法加载模型「${modelLabel}」：模型配置文件无法解析或格式不正确（${detail}）。`,
      error,
    )
  }
  return createEngineError(
    ENGINE_ERROR_CODES.MODEL_LOAD_FAILED,
    `无法加载模型「${modelLabel}」${detail === '' ? '。' : `：${detail}`}`,
    error,
  )
}

// ---------------------------------------------------------------------------
// PetEngine
// ---------------------------------------------------------------------------

/**
 * Imperative Live2D renderer for the pet overlay.
 *
 * Lifecycle: `mount()` -> `loadModel()` -> `setSize()` / `setPaused()` /
 * `setFollowCursor()` / `interact()` -> `destroy()`.
 *
 * `destroy()` is terminal. PIXI's renderer teardown intentionally loses the
 * WebGL context of the provided canvas, so a fresh canvas and a fresh
 * `PetEngine` instance must be used for a retry or re-mount.
 */
export class PetEngine {
  _canvas = null
  _app = null
  _model = null
  _modelInfo = null
  _fit = null
  _visibleBounds = null
  _size = null
  _maxFPS = DEFAULT_MAX_FPS

  _destroyed = false
  _paused = false
  _followCursor = true
  _loadPending = 0
  _loadChain = Promise.resolve()
  _updateErrorLogged = false

  _tickerAttached = false
  _pointerListenerAttached = false

  _focusRaf = 0
  _pendingPointer = null
  _lastPointer = null

  /**
   * @param {{ canvas?: HTMLCanvasElement, maxFPS?: number }} [options]
   */
  constructor(options = {}) {
    const source = options !== null && typeof options === 'object' ? options : {}
    this._canvas = source.canvas ?? null
    this._maxFPS = normalizeMaxFPS(source.maxFPS)
  }

  /** Whether the PIXI application is mounted and the engine is still alive. */
  get isMounted() {
    return !this._destroyed && this._app !== null
  }

  /** Whether a model is loaded and ready to render/interact. */
  get isReady() {
    return this.isMounted
      && this._model !== null
      && !this._model.destroyed
      && this._loadPending === 0
  }

  get isLoading() {
    return this._loadPending > 0
  }

  get isPaused() {
    return this._paused
  }

  get isDestroyed() {
    return this._destroyed
  }

  get modelName() {
    return this._modelInfo?.name ?? null
  }

  /**
   * Snapshot of the engine state for UI readiness indicators.
   * @returns {Record<string, unknown>}
   */
  getStatus() {
    const app = this._app
    const width = app !== null ? positiveNumber(app.screen?.width) : (this._size?.width ?? 0)
    const height = app !== null ? positiveNumber(app.screen?.height) : (this._size?.height ?? 0)
    return {
      mounted: this.isMounted,
      ready: this.isReady,
      loading: this.isLoading,
      paused: this._paused,
      followCursor: this._followCursor,
      destroyed: this._destroyed,
      modelName: this.modelName,
      motionGroups: [...(this._modelInfo?.motionGroups ?? [])],
      expressions: [...(this._modelInfo?.expressions ?? [])],
      hitAreas: [...(this._modelInfo?.hitAreas ?? [])],
      width,
      height,
    }
  }

  // -- Lifecycle ------------------------------------------------------------

  /**
   * Create the transparent PIXI application on the provided canvas and start
   * the render loop. Idempotent: repeated calls resolve with the same engine.
   *
   * @returns {Promise<PetEngine>}
   */
  async mount() {
    if (this._destroyed) throw engineDestroyedError()
    if (this._app !== null) return this
    const canvas = this._canvas
    if (!isCanvasLike(canvas)) {
      throw createEngineError(
        ENGINE_ERROR_CODES.NO_CANVAS,
        '无法初始化 Live2D 引擎：未提供有效的 canvas 元素。',
      )
    }
    if (!detectWebGLSupport()) {
      throw createEngineError(
        ENGINE_ERROR_CODES.WEBGL_UNAVAILABLE,
        '当前浏览器无法使用 WebGL，Live2D 模型无法显示。',
      )
    }

    const initial = this._resolveInitialSize(canvas)
    const resolution = Math.min(resolveDevicePixelRatio(), MAX_DEVICE_PIXEL_RATIO)
    let app = null
    try {
      app = new Application({
        view: canvas,
        width: initial.width,
        height: initial.height,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution,
        // We own the render loop start/stop so setPaused can freeze it cleanly.
        autoStart: false,
        sharedTicker: false,
        preserveDrawingBuffer: false,
      })
      this._assertRendererReady(app)
      app.ticker.maxFPS = this._maxFPS
      // NORMAL priority runs before Application's LOW-priority render callback.
      app.ticker.add(this._tick, null, UPDATE_PRIORITY.NORMAL)
      this._tickerAttached = true
      this._app = app
      this._size = {
        width: Math.max(1, Math.round(positiveNumber(app.screen?.width, initial.width))),
        height: Math.max(1, Math.round(positiveNumber(app.screen?.height, initial.height))),
      }
      app = null
    } catch (error) {
      if (this._app !== null) {
        this._disposeApp()
      } else {
        disposeApplication(app)
      }
      if (error && error.name === 'PetEngineError') throw error
      const detail = errorMessageOf(error)
      if (/webgl|context/i.test(detail)) {
        throw createEngineError(
          ENGINE_ERROR_CODES.WEBGL_UNAVAILABLE,
          '当前浏览器无法使用 WebGL，Live2D 模型无法显示。',
          error,
        )
      }
      throw createEngineError(
        ENGINE_ERROR_CODES.PIXI_INIT_FAILED,
        `Live2D 渲染引擎初始化失败${detail === '' ? '。' : `：${detail}`}`,
        error,
      )
    }

    this._syncPointerListener()
    if (!this._paused && this._app !== null) {
      try {
        this._app.ticker.start()
      } catch (error) {
        logWarn('启动渲染循环失败。', error)
      }
    }
    return this
  }

  /**
   * Load a model from normalized `{ path, blob }` entries.
   *
   * The previous model is destroyed before the new one starts loading. Failed
   * loads leave the engine mounted but model-less, with blob URLs and cached
   * textures created for the attempt released. Loads are serialized so rapid
   * model switches cannot interleave PIXI resources.
   *
   * @param {{ files?: Array<{ path: string, blob: Blob }>, name?: string }} [options]
   * @returns {Promise<{ name: string, motionGroups: string[], expressions: string[], hitAreas: string[], width: number, height: number, naturalWidth: number, naturalHeight: number, scale: number }>}
   */
  async loadModel(options = {}) {
    if (this._destroyed) throw engineDestroyedError()
    const source = options !== null && typeof options === 'object' ? options : {}
    const requestedName = normalizeModelName(source.name)
    this._loadPending += 1
    const run = () => this._runLoadModel(source.files, requestedName)
    const task = this._loadChain.then(run, run)
    this._loadChain = task.then(() => undefined, () => undefined)
    try {
      return await task
    } finally {
      this._loadPending = Math.max(0, this._loadPending - 1)
    }
  }

  /**
   * Resize the renderer and re-fit the model. Safe before mount (the size is
   * remembered and applied when mounting) and before/while a model is loading.
   *
   * @param {number} width - CSS pixels.
   * @param {number} height - CSS pixels.
   * @returns {boolean} Whether the size was accepted.
   */
  setSize(width, height) {
    if (this._destroyed) return false
    const nextWidth = normalizeDimension(width)
    const nextHeight = normalizeDimension(height)
    if (nextWidth === null || nextHeight === null) return false
    this._size = { width: nextWidth, height: nextHeight }
    const app = this._app
    if (app === null) return true

    const currentWidth = Math.round(positiveNumber(app.screen?.width))
    const currentHeight = Math.round(positiveNumber(app.screen?.height))
    if (currentWidth === nextWidth && currentHeight === nextHeight) {
      if (this._model !== null && this._fit === null) this._fitModel()
      return true
    }
    try {
      app.renderer.resize(nextWidth, nextHeight)
    } catch (error) {
      logWarn('调整 Live2D 画布尺寸失败。', error)
      return false
    }
    if (this._model !== null) {
      this._fitModel()
      if (this._paused || !app.ticker.started) this._renderOnce()
    }
    return true
  }

  /**
   * Pause or resume rendering while keeping the model and WebGL resources
   * intact (used when the pet is collapsed or the page is hidden). Safe before
   * or while mount() is in progress; the state is applied when mounting.
   *
   * @param {boolean} paused
   * @returns {boolean} The paused state that was applied.
   */
  setPaused(paused) {
    const next = Boolean(paused)
    if (this._destroyed) return next
    this._paused = next
    const app = this._app
    if (app === null) return next
    if (next) {
      this._cancelFocusFrame()
      try {
        app.ticker.stop()
      } catch (error) {
        logWarn('暂停渲染循环失败。', error)
      }
      return next
    }
    try {
      if (!app.ticker.started) app.ticker.start()
    } catch (error) {
      logWarn('恢复渲染循环失败。', error)
    }
    if (this._followCursor && this._lastPointer !== null) {
      this.focusAt(this._lastPointer.clientX, this._lastPointer.clientY)
    }
    return next
  }

  /**
   * Enable or disable gaze following of the global pointer. Disabling resets
   * the gaze towards the neutral position.
   *
   * @param {boolean} enabled
   * @returns {boolean} The applied state.
   */
  setFollowCursor(enabled) {
    const next = Boolean(enabled)
    if (this._destroyed) return next
    this._followCursor = next
    if (!next) {
      this._cancelFocusFrame()
      this._resetFocus()
    } else if (!this._paused && this._lastPointer !== null) {
      this.focusAt(this._lastPointer.clientX, this._lastPointer.clientY)
    }
    this._syncPointerListener()
    return next
  }

  /**
   * Point the model's gaze at a viewport (client) coordinate.
   * Explicit calls work even when cursor following is disabled.
   *
   * @param {number} clientX
   * @param {number} clientY
   * @returns {boolean} Whether the focus target was applied.
   */
  focusAt(clientX, clientY) {
    if (this._destroyed) return false
    const model = this._model
    const app = this._app
    if (model === null || app === null || model.destroyed) return false
    const point = this._clientToCanvasPoint(clientX, clientY)
    if (point === null) return false
    try {
      // Live2DModel.focus() skips the transform update; keep the world
      // transform fresh so fitting changes apply immediately.
      model.updateTransform?.()
      model.focus(point.x, point.y)
      return true
    } catch (error) {
      logWarn('更新模型视线失败。', error)
      return false
    }
  }

  /**
   * Handle a tap on the pet: hit-test, play a matching motion group, and
   * occasionally play a random expression. Never rejects; failures are logged
   * and reported through the returned result.
   *
   * @param {number} clientX
   * @param {number} clientY
   * @returns {Promise<{ hitAreas: string[], motionGroup: string | null, expression: string | null }>}
   */
  async interact(clientX, clientY) {
    const result = { hitAreas: [], motionGroup: null, expression: null }
    if (this._destroyed) return result
    const model = this._model
    const app = this._app
    if (model === null || app === null || model.destroyed || this._loadPending > 0) return result
    try {
      const point = this._clientToCanvasPoint(clientX, clientY) ?? {
        x: positiveNumber(app.screen?.width) / 2,
        y: positiveNumber(app.screen?.height) / 2,
      }

      let hitAreas = []
      try {
        const hits = typeof model.hitTest === 'function' ? model.hitTest(point.x, point.y) : []
        if (Array.isArray(hits)) hitAreas = hits.filter(name => typeof name === 'string')
      } catch (error) {
        logWarn('检测点击区域失败。', error)
      }
      result.hitAreas = hitAreas

      const internalModel = model.internalModel
      const motionManager = internalModel?.motionManager
      const definitions = motionManager?.definitions !== null && typeof motionManager?.definitions === 'object'
        ? motionManager.definitions
        : {}
      const idleGroup = typeof motionManager?.groups?.idle === 'string' && motionManager.groups.idle !== ''
        ? motionManager.groups.idle
        : IDLE_GROUP_FALLBACK
      const candidates = buildMotionCandidates(definitions, { hitAreas, idleGroup }).slice(0, MAX_MOTION_ATTEMPTS)
      for (const group of candidates) {
        if (this._destroyed || this._model !== model) return result
        try {
          const started = await model.motion(group)
          if (started && this._model === model && !this._destroyed) {
            result.motionGroup = group
            break
          }
        } catch (error) {
          logWarn(`播放动作组「${group}」失败。`, error)
        }
      }

      const expressionManager = motionManager?.expressionManager
      const expressionDefinitions = Array.isArray(expressionManager?.definitions)
        ? expressionManager.definitions
        : []
      if (
        expressionDefinitions.length > 0
        && Math.random() < EXPRESSION_PROBABILITY
        && !this._destroyed
        && this._model === model
      ) {
        try {
          const applied = await model.expression()
          if (applied && this._model === model && !this._destroyed) {
            let index = -1
            try {
              if (Array.isArray(expressionManager.expressions)) {
                index = expressionManager.expressions.indexOf(expressionManager.currentExpression)
              }
            } catch {
              index = -1
            }
            result.expression = expressionNameAt(expressionDefinitions, index)
          }
        } catch (error) {
          logWarn('播放随机表情失败。', error)
        }
      }
    } catch (error) {
      logWarn('处理点击互动失败。', error)
    }
    return result
  }

  /**
   * Tear down the model, render loop, listeners, ticker and PIXI application.
   * Idempotent and terminal: the canvas remains in React's control, but Pixi
   * loses its WebGL context, so a new canvas + new PetEngine are needed to
   * mount again. The engine drops its canvas reference.
   */
  destroy() {
    if (this._destroyed) return
    this._destroyed = true
    this._cancelFocusFrame()
    this._followCursor = false
    this._lastPointer = null
    this._syncPointerListener()

    this._disposeModel()
    this._detachTicker()

    const app = this._app
    this._app = null
    this._size = null
    this._fit = null
    this._visibleBounds = null
    this._modelInfo = null
    this._paused = false
    this._loadPending = 0
    this._loadChain = Promise.resolve()
    disposeApplication(app)
    this._canvas = null
  }

  // -- Internals ------------------------------------------------------------

  _runLoadModel(files, requestedName) {
    const modelLabel = requestedName ?? '未命名模型'
    return (async () => {
      if (this._destroyed) throw engineDestroyedError()
      const fileList = buildModelFiles(files)
      if (this._app === null) await this.mount()
      if (this._destroyed || this._app === null) throw engineDestroyedError()
      const app = this._app
      if (!(await ensureCubismCoreReady())) {
        throw createEngineError(
          ENGINE_ERROR_CODES.MODEL_LOAD_FAILED,
          `无法加载模型「${modelLabel}」：Live2D Cubism Core 尚未就绪或初始化失败。`,
        )
      }
      if (this._destroyed || this._app !== app) throw engineDestroyedError()

      // The old model must be gone before the replacement starts loading.
      this._disposeModel()
      this._fit = null
      this._visibleBounds = null
      this._modelInfo = null

      const tracking = beginObjectURLTracking(fileList)
      let model = null
      try {
        model = await Live2DModel.from(fileList, {
          // Forward-compatible options. pixi-live2d-display 0.4.0 ignores
          // `ticker`, `autoHitTest` and `autoFocus`; its `autoInteract: false`
          // disables the library's own pointer handling, and model updates are
          // driven from app.ticker in `_tick` (single requestAnimationFrame
          // loop, real pause support).
          ticker: app.ticker,
          autoUpdate: false,
          autoHitTest: false,
          autoFocus: false,
          autoInteract: false,
        })
      } catch (error) {
        releaseTrackedObjectURLs(tracking.urls)
        throw normalizeLoadError(modelLabel, error)
      } finally {
        tracking.release()
      }

      if (this._destroyed || this._app !== app || app === null) {
        disposeLive2DModel(model)
        throw engineDestroyedError()
      }
      try {
        this._attachLoadedModel(model, requestedName, app)
      } catch (error) {
        disposeLive2DModel(model)
        this._model = null
        this._fit = null
        this._visibleBounds = null
        this._modelInfo = null
        throw normalizeLoadError(modelLabel, error)
      }
      return this._modelReport()
    })()
  }

  _attachLoadedModel(model, requestedName, app) {
    const internalModel = model?.internalModel
    if (internalModel === null || internalModel === undefined) {
      throw createEngineError(ENGINE_ERROR_CODES.MODEL_LOAD_FAILED, '无法加载模型：模型内部数据缺失。')
    }
    try {
      model.anchor?.set?.(0, 0)
    } catch (error) {
      logWarn('重置模型锚点失败。', error)
    }
    app.stage.addChild(model)
    this._model = model
    this._updateErrorLogged = false
    this._modelInfo = describeModel(internalModel, requestedName)
    this._fitModel()
    if (this._followCursor && !this._paused && this._lastPointer !== null) {
      this.focusAt(this._lastPointer.clientX, this._lastPointer.clientY)
    }
    // If the engine is paused (or the ticker is not running for any reason),
    // draw one frame so the freshly loaded model is visible immediately.
    if (this._paused || !app.ticker.started) this._renderOnce()
  }

  _modelReport() {
    const info = this._modelInfo
    if (info === null) {
      return {
        name: '',
        motionGroups: [],
        expressions: [],
        hitAreas: [],
        width: 0,
        height: 0,
        naturalWidth: 0,
        naturalHeight: 0,
        scale: 1,
      }
    }
    return {
      name: info.name,
      motionGroups: [...info.motionGroups],
      expressions: [...info.expressions],
      hitAreas: [...info.hitAreas],
      width: info.width,
      height: info.height,
      naturalWidth: info.naturalWidth,
      naturalHeight: info.naturalHeight,
      scale: info.scale,
    }
  }

  _assertRendererReady(app) {
    const renderer = app?.renderer
    const gl = renderer?.gl
    if (!renderer || !gl) {
      throw createEngineError(
        ENGINE_ERROR_CODES.WEBGL_UNAVAILABLE,
        '当前浏览器无法使用 WebGL，Live2D 模型无法显示。',
      )
    }
    let lost = false
    try {
      lost = typeof gl.isContextLost === 'function' && gl.isContextLost()
    } catch {
      lost = false
    }
    if (lost) {
      throw createEngineError(
        ENGINE_ERROR_CODES.WEBGL_UNAVAILABLE,
        '当前 canvas 的 WebGL 上下文不可用（可能已被上一个引擎释放），请换用新的 canvas 重新创建桌宠。',
      )
    }
  }

  _resolveInitialSize(canvas) {
    if (this._size !== null) return { width: this._size.width, height: this._size.height }
    let width = 0
    let height = 0
    try {
      width = Number(canvas.clientWidth) || 0
      height = Number(canvas.clientHeight) || 0
    } catch {
      width = 0
      height = 0
    }
    if (!(width > 0) || !(height > 0)) {
      try {
        const rect = canvas.getBoundingClientRect()
        if (!(width > 0) && rect && Number.isFinite(rect.width) && rect.width > 0) width = rect.width
        if (!(height > 0) && rect && Number.isFinite(rect.height) && rect.height > 0) height = rect.height
      } catch {
        // Fall through to intrinsic dimensions.
      }
    }
    if (!(width > 0)) width = Number(canvas.width) || 0
    if (!(height > 0)) height = Number(canvas.height) || 0
    if (!(width > 0)) width = FALLBACK_CANVAS_SIZE
    if (!(height > 0)) height = FALLBACK_CANVAS_SIZE
    return {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    }
  }

  _syncPointerListener() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    const shouldListen = !this._destroyed && this._app !== null && this._followCursor
    if (shouldListen && !this._pointerListenerAttached) {
      window.addEventListener('pointermove', this._handlePointerMove, { passive: true })
      this._pointerListenerAttached = true
    } else if (!shouldListen && this._pointerListenerAttached) {
      window.removeEventListener('pointermove', this._handlePointerMove)
      this._pointerListenerAttached = false
    }
  }

  _handlePointerMove = (event) => {
    if (!this._followCursor || this._destroyed || this._model === null || this._app === null) return
    const clientX = Number(event?.clientX)
    const clientY = Number(event?.clientY)
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return
    const pointer = { clientX, clientY }
    this._lastPointer = pointer
    if (this._paused) return
    this._pendingPointer = pointer
    if (this._focusRaf !== 0) return
    const requestFrame = globalThis.requestAnimationFrame
    if (typeof requestFrame !== 'function') {
      this._pendingPointer = null
      this.focusAt(clientX, clientY)
      return
    }
    try {
      this._focusRaf = requestFrame(() => {
        this._focusRaf = 0
        const pending = this._pendingPointer
        this._pendingPointer = null
        if (pending !== null && this._followCursor && !this._destroyed && !this._paused) {
          this.focusAt(pending.clientX, pending.clientY)
        }
      })
    } catch (error) {
      this._pendingPointer = null
      logWarn('调度视线更新失败。', error)
    }
  }

  _cancelFocusFrame() {
    this._pendingPointer = null
    const id = this._focusRaf
    this._focusRaf = 0
    if (id !== 0 && typeof globalThis.cancelAnimationFrame === 'function') {
      try {
        globalThis.cancelAnimationFrame(id)
      } catch {
        // Ignore cancellation failures.
      }
    }
  }

  _resetFocus() {
    const model = this._model
    if (model === null || model.destroyed) return
    try {
      const controller = model.internalModel?.focusController
      if (controller && typeof controller.focus === 'function') controller.focus(0, 0)
    } catch (error) {
      logWarn('重置视线失败。', error)
    }
  }

  /**
   * Map viewport (client) coordinates into renderer/world CSS pixels. The
   * ratio between the canvas' rendered rect and the renderer screen keeps this
   * correct if CSS transforms scale the pet surface.
   */
  _clientToCanvasPoint(clientX, clientY) {
    const x = Number(clientX)
    const y = Number(clientY)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    const canvas = this._canvas
    const app = this._app
    if (canvas === null || app === null) return null
    let rect = null
    try {
      rect = canvas.getBoundingClientRect()
    } catch {
      rect = null
    }
    if (rect === null || rect === undefined) return null
    const screenWidth = positiveNumber(app.screen?.width)
    const screenHeight = positiveNumber(app.screen?.height)
    const rectWidth = positiveNumber(rect.width)
    const rectHeight = positiveNumber(rect.height)
    const scaleX = rectWidth > 0 && screenWidth > 0 ? screenWidth / rectWidth : 1
    const scaleY = rectHeight > 0 && screenHeight > 0 ? screenHeight / rectHeight : 1
    return {
      x: (x - (Number(rect.left) || 0)) * scaleX,
      y: (y - (Number(rect.top) || 0)) * scaleY,
    }
  }

  _tick = () => {
    const app = this._app
    const model = this._model
    if (this._destroyed || this._paused || app === null || model === null || model.destroyed) return
    const deltaMS = Number(app.ticker?.deltaMS)
    if (!Number.isFinite(deltaMS) || deltaMS <= 0) return
    try {
      // pixi-live2d-display accumulates delta until _render() consumes it.
      model.update(deltaMS)
    } catch (error) {
      if (!this._updateErrorLogged) {
        this._updateErrorLogged = true
        logWarn('模型更新出错，已跳过异常帧。', error)
      }
    }
  }

  _renderOnce() {
    const app = this._app
    if (app === null || this._destroyed) return
    try {
      app.render()
    } catch (error) {
      logWarn('渲染单帧失败。', error)
    }
  }

  _measureVisibleBounds(internalModel) {
    return measureVisibleBounds(internalModel)
  }

  _fallbackVisibleBounds(internalModel) {
    const matrix = internalModel?.localTransform ?? null
    const originalWidth = Number(internalModel?.originalWidth)
    const originalHeight = Number(internalModel?.originalHeight)
    if (
      Number.isFinite(originalWidth)
      && Number.isFinite(originalHeight)
      && originalWidth > 0
      && originalHeight > 0
    ) {
      const rectBounds = boundsFromVertices(
        [[0, 0, originalWidth, 0, originalWidth, originalHeight, 0, originalHeight]],
        matrix,
      )
      if (rectBounds !== null) return rectBounds
    }
    // Last resort: treat the canvas size as the model bounds; the fit still
    // scales the model into the padded viewport.
    const canvas = this._canvas
    const width = positiveNumber(canvas?.width, canvas?.clientWidth, this._app?.screen?.width)
      || FALLBACK_CANVAS_SIZE
    const height = positiveNumber(canvas?.height, canvas?.clientHeight, this._app?.screen?.height)
      || FALLBACK_CANVAS_SIZE
    return { minX: 0, minY: 0, maxX: width, maxY: height }
  }

  _fitModel() {
    const app = this._app
    const model = this._model
    if (this._destroyed || app === null || model === null || model.destroyed) return false
    const width = positiveNumber(app.screen?.width)
    const height = positiveNumber(app.screen?.height)
    if (!(width > 0) || !(height > 0)) return false
    const internalModel = model.internalModel
    if (internalModel === null || internalModel === undefined || internalModel.destroyed) return false

    let bounds = null
    try {
      bounds = this._measureVisibleBounds(internalModel)
    } catch (error) {
      logWarn('计算模型可见边界失败，将回退到模型/画布尺寸。', error)
      bounds = null
    }
    if (bounds === null) bounds = this._fallbackVisibleBounds(internalModel)

    const fit = computeFitTransform(bounds, width, height, FIT_PADDING)
    if (fit === null) {
      logWarn('模型可见边界无效，跳过画布适配。')
      return false
    }
    try {
      model.scale.set(fit.scale, fit.scale)
      model.position.set(fit.x, fit.y)
      // Live2DModel.focus() maps coordinates with skipUpdate=true, so refresh
      // the world transform before any gaze/hit-test call sneaks in pre-render.
      model.updateTransform?.()
    } catch (error) {
      logWarn('应用模型适配变换失败。', error)
      return false
    }

    this._fit = fit
    this._visibleBounds = bounds
    if (this._modelInfo !== null) {
      this._modelInfo.width = fit.width
      this._modelInfo.height = fit.height
      this._modelInfo.naturalWidth = bounds.maxX - bounds.minX
      this._modelInfo.naturalHeight = bounds.maxY - bounds.minY
      this._modelInfo.scale = fit.scale
    }
    return true
  }

  _disposeModel() {
    const model = this._model
    this._model = null
    this._updateErrorLogged = false
    disposeLive2DModel(model)
  }

  _detachTicker() {
    if (!this._tickerAttached) return
    this._tickerAttached = false
    try {
      this._app?.ticker?.remove(this._tick, null)
    } catch (error) {
      logWarn('移除渲染 ticker 回调失败。', error)
    }
  }

  _disposeApp() {
    this._detachTicker()
    this._disposeModel()
    const app = this._app
    this._app = null
    this._fit = null
    this._visibleBounds = null
    this._modelInfo = null
    disposeApplication(app)
  }
}
