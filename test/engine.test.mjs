/**
 * Node-side self tests for src/client/engine.js.
 *
 * Real WebGL rendering cannot run here. These tests cover the pure fitting and
 * motion-selection helpers, visible-bounds measurement against the real
 * Mark-kun moc3 (parsed through Live2DCubismCore in Node), and the engine's
 * non-WebGL lifecycle/error paths.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// The generated Cubism core wrapper and pixi-live2d-display/cubism4 are
// browser modules; give them the bare globals they read at import time.
globalThis.window = globalThis
globalThis.document = { currentScript: null }

const engine = await import('../src/client/engine.js')
const {
  PetEngine,
  ENGINE_ERROR_CODES,
  boundsFromVertices,
  computeFitTransform,
  measureVisibleBounds,
  listMotionGroups,
  listExpressionNames,
  buildMotionCandidates,
} = engine

const EPSILON = 1e-9
function assertClose(actual, expected, tolerance = 1e-9) {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  )
}

function assertBoundsClose(actual, expected, tolerance = 1e-6) {
  assert.ok(actual !== null, 'bounds should not be null')
  for (const key of ['minX', 'minY', 'maxX', 'maxY']) {
    assertClose(actual[key], expected[key], tolerance)
  }
}

async function waitForCubismCore() {
  const core = globalThis.Live2DCubismCore
  assert.ok(core, 'Live2DCubismCore global missing')
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      if (Number.isFinite(core.Version.csmGetVersion())) return core
    } catch {
      // The embedded WASM runtime is still initializing.
    }
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('Live2DCubismCore did not become ready in time')
}

// ---------------------------------------------------------------------------
// Pure: computeFitTransform
// ---------------------------------------------------------------------------

test('computeFitTransform centers horizontally, bottom-aligns and pads by 4%', () => {
  const fit = computeFitTransform({ minX: 100, minY: 50, maxX: 300, maxY: 250 }, 240, 240)
  assert.ok(fit !== null)
  assertClose(fit.scale, 220.8 / 200)
  assertClose(fit.width, 220.8)
  assertClose(fit.height, 220.8)
  // Visible bounds fill the padded box on every side for a square model.
  assertClose(fit.x + fit.scale * 100, 240 * 0.04)
  assertClose(fit.x + fit.scale * 300, 240 * 0.96)
  assertClose(fit.y + fit.scale * 50, 240 * 0.04)
  assertClose(fit.y + fit.scale * 250, 240 * 0.96)
  // bottom aligned + horizontally centered
  assertClose(fit.y + fit.scale * 250, 240 * 0.96)
  assertClose(fit.x + fit.scale * 200, 120)
})

test('computeFitTransform scales by the limiting axis and keeps bottom alignment', () => {
  const fit = computeFitTransform({ minX: 0, minY: 0, maxX: 400, maxY: 100 }, 240, 240)
  assert.ok(fit !== null)
  assertClose(fit.scale, 220.8 / 400)
  assertClose(fit.width, 220.8)
  assertClose(fit.height, 55.2)
  assertClose(fit.x, 9.6)
  assertClose(fit.y, 240 * 0.96 - 55.2)
  assertClose(fit.x + fit.scale * 400, 240 * 0.96)
  assertClose(fit.y + fit.scale * 100, 240 * 0.96)
})

test('computeFitTransform handles non-square viewports and offset/negative bounds', () => {
  const fit = computeFitTransform({ minX: -50, minY: 20, maxX: 150, maxY: 120 }, 300, 200, 0)
  assert.ok(fit !== null)
  assertClose(fit.scale, 1.5)
  assertClose(fit.x, 75)
  assertClose(fit.y, 20)
  // Padded box is the full viewport when padding = 0.
  assertClose(fit.x + fit.scale * -50, 0)
  assertClose(fit.x + fit.scale * 150, 300)
  assertClose(fit.y + fit.scale * 120, 200)
  assertClose(fit.x + fit.scale * 50, 150)
})

test('computeFitTransform handles tall models in wide viewports', () => {
  const fit = computeFitTransform({ minX: 0, minY: 0, maxX: 100, maxY: 1000 }, 400, 200, 0.04)
  assert.ok(fit !== null)
  const availableHeight = 200 * 0.92
  assertClose(fit.scale, availableHeight / 1000)
  assertClose(fit.height, availableHeight)
  assertClose(fit.width, fit.scale * 100)
  assertClose(fit.x + fit.scale * 50, 200)
  assertClose(fit.y + fit.scale * 1000, 200 * 0.96)
})

test('computeFitTransform clamps padding and rejects invalid input', () => {
  const clamped = computeFitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100, 100, 0.9)
  assert.ok(clamped !== null)
  assertClose(clamped.scale, 10 / 10) // padding clamped to 0.45 -> 10% available
  assertClose(clamped.width, 10)

  const badBounds = computeFitTransform({ minX: 0, minY: 0, maxX: 0, maxY: 10 }, 100, 100)
  assert.equal(badBounds, null)
  assert.equal(computeFitTransform(null, 100, 100), null)
  assert.equal(computeFitTransform({ minX: NaN, minY: 0, maxX: 10, maxY: 10 }, 100, 100), null)
  assert.equal(computeFitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 0, 100), null)
  assert.equal(computeFitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100, -5), null)
  assert.equal(computeFitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, Infinity, 100), null)
  // NaN padding falls back to the default 4%.
  const nanPadding = computeFitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100, 100, NaN)
  const defaultPadding = computeFitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 100, 100, 0.04)
  assert.ok(nanPadding !== null && defaultPadding !== null)
  assertClose(nanPadding.scale, defaultPadding.scale)
  assertClose(nanPadding.y, defaultPadding.y)
})

// ---------------------------------------------------------------------------
// Pure: boundsFromVertices
// ---------------------------------------------------------------------------

test('boundsFromVertices unions vertices and applies the affine matrix', () => {
  const bounds = boundsFromVertices([
    new Float32Array([0, 0, 10, 0, 10, 20, 0, 20]),
    [100, 50, -10, 5],
  ])
  assertBoundsClose(bounds, { minX: -10, minY: 0, maxX: 100, maxY: 50 })

  const transformed = boundsFromVertices(
    [[0, 0, 10, 20]],
    { a: 2, b: 0, c: 0, d: -1, tx: 5, ty: 10 },
  )
  // (0,0) -> (5,10); (10,20) -> (25,-10)
  assertBoundsClose(transformed, { minX: 5, minY: -10, maxX: 25, maxY: 10 })

  const translated = boundsFromVertices([[0, 0, 4, 8]], { a: 1, b: 0, c: 3, d: 1, tx: -2, ty: 7 })
  // (0,0) -> (-2,7); (4,8) -> (4+24-2, 8+7) = (26, 15)
  assertBoundsClose(translated, { minX: -2, minY: 7, maxX: 26, maxY: 15 })
})

test('boundsFromVertices ignores non-finite data and invalid matrices', () => {
  const filtered = boundsFromVertices([[NaN, 0, 5, 5, Infinity, -3, -Infinity, 9, 10, 20, 5]], null)
  assertBoundsClose(filtered, { minX: 5, minY: 5, maxX: 10, maxY: 20 })

  // A completely non-finite vertex list yields no bounds.
  assert.equal(boundsFromVertices([[NaN, NaN, Infinity, Infinity]]), null)
  assert.equal(boundsFromVertices([]), null)
  assert.equal(boundsFromVertices(null), null)
  assert.equal(boundsFromVertices('nope'), null)
  assert.equal(boundsFromVertices([null, undefined, 42, 'abc', []]), null)

  // An invalid matrix is treated as identity.
  const invalidMatrix = boundsFromVertices([[1, 2, 3, 4]], { a: NaN, b: 0, c: 0, d: 1, tx: 100, ty: 100 })
  assertBoundsClose(invalidMatrix, { minX: 1, minY: 2, maxX: 3, maxY: 4 })

  // Odd trailing values are ignored.
  const odd = boundsFromVertices([[1, 2, 3, 4, 99]])
  assertBoundsClose(odd, { minX: 1, minY: 2, maxX: 3, maxY: 4 })
})

// ---------------------------------------------------------------------------
// Pure: motion groups, expression names, candidates
// ---------------------------------------------------------------------------

test('listMotionGroups drops empty and malformed entries', () => {
  assert.deepEqual(
    listMotionGroups({ Idle: [{}], Empty: [], TapBody: [{}, {}], Weird: 'x', Null: null }),
    ['Idle', 'TapBody'],
  )
  assert.deepEqual(listMotionGroups(null), [])
  assert.deepEqual(listMotionGroups(undefined), [])
  assert.deepEqual(listMotionGroups({}), [])
  assert.deepEqual(listMotionGroups('bad'), [])
})

test('listExpressionNames uses Name, File, then a stable fallback', () => {
  assert.deepEqual(
    listExpressionNames([
      { Name: 'Happy', File: 'expressions/happy.exp3.json' },
      { File: 'expressions/sad.exp3.json' },
      { Name: '   ', File: 'expressions/blank.exp3.json' },
      {},
      null,
    ]),
    ['Happy', 'expressions/sad.exp3.json', 'expressions/blank.exp3.json', 'expression-4', 'expression-5'],
  )
  assert.deepEqual(listExpressionNames(null), [])
  assert.deepEqual(listExpressionNames([]), [])
})

const SAMPLE_DEFINITIONS = {
  Idle: [{ File: 'idle1' }],
  TapBody: [{ File: 'tap1' }, { File: 'tap2' }],
  TapHead: [{ File: 'tap3' }],
  Flick: [{ File: 'flick1' }],
}

test('buildMotionCandidates prefers hit-area groups, then tap/touch, then non-idle', () => {
  const headHit = buildMotionCandidates(SAMPLE_DEFINITIONS, {
    hitAreas: ['Head'],
    idleGroup: 'Idle',
    random: () => 0,
  })
  assert.equal(headHit[0], 'TapHead')
  assert.equal(new Set(headHit).size, headHit.length, 'candidates must be de-duplicated')
  assert.deepEqual(new Set(headHit), new Set(['TapHead', 'TapBody', 'Flick', 'Idle']))
  assert.equal(headHit[headHit.length - 1], 'Idle')

  const bodyHit = buildMotionCandidates(SAMPLE_DEFINITIONS, {
    hitAreas: ['Body'],
    idleGroup: 'Idle',
    random: () => 0,
  })
  assert.equal(bodyHit[0], 'TapBody')
  assert.equal(bodyHit[bodyHit.length - 1], 'Idle')

  const genericHit = buildMotionCandidates(SAMPLE_DEFINITIONS, {
    hitAreas: ['SomethingElse'],
    idleGroup: 'Idle',
    random: () => 0,
  })
  // No hit-area name match, so a tap/touch group comes first.
  assert.ok(['TapBody', 'TapHead'].includes(genericHit[0]), `unexpected first group ${genericHit[0]}`)
  assert.equal(genericHit[genericHit.length - 1], 'Idle')
  assert.deepEqual(new Set(genericHit), new Set(['TapBody', 'TapHead', 'Flick', 'Idle']))
})

test('buildMotionCandidates without a hit uses random non-idle groups before idle', () => {
  for (const seed of [0, 0.25, 0.5, 0.75, 0.99]) {
    const candidates = buildMotionCandidates(SAMPLE_DEFINITIONS, {
      hitAreas: [],
      idleGroup: 'Idle',
      random: () => seed,
    })
    assert.deepEqual(new Set(candidates), new Set(['TapBody', 'TapHead', 'Flick', 'Idle']))
    assert.equal(candidates[candidates.length - 1], 'Idle')
    assert.ok(!['TapBody', 'TapHead', 'Flick'].includes(candidates[3]))
  }
})

test('buildMotionCandidates falls back to idle when it is the only group', () => {
  assert.deepEqual(
    buildMotionCandidates({ Idle: [{ File: 'x' }] }, { hitAreas: ['Body'], random: () => 0 }),
    ['Idle'],
  )
  assert.deepEqual(buildMotionCandidates({ Idle: [] }, { hitAreas: [], random: () => 0 }), [])
  assert.deepEqual(buildMotionCandidates(null, { hitAreas: [], random: () => 0 }), [])
})

test('buildMotionCandidates honours custom idle groups and skips empty groups', () => {
  const candidates = buildMotionCandidates(
    { Rest: [{ File: 'r' }], TapBody: [{ File: 't' }], Empty: [] },
    { hitAreas: [], idleGroup: 'Rest', random: () => 0 },
  )
  assert.deepEqual(candidates, ['TapBody', 'Rest'])

  // A lowercase "idle" group is recognized even when the configured name differs.
  const lower = buildMotionCandidates(
    { idle: [{ File: 'i' }], TapBody: [{ File: 't' }] },
    { hitAreas: ['Body'], idleGroup: 'Idle', random: () => 0 },
  )
  assert.deepEqual(lower, ['TapBody', 'idle'])

  // Empty hit/motion groups are ignored safely.
  const sparse = buildMotionCandidates(
    { Idle: [], TapBody: [{ File: 't' }], TapHead: [] },
    { hitAreas: ['Head'], idleGroup: 'Idle', random: () => 0 },
  )
  assert.deepEqual(sparse, ['TapBody'])
})

// ---------------------------------------------------------------------------
// measureVisibleBounds with fake internal models
// ---------------------------------------------------------------------------

test('measureVisibleBounds unions drawables, skips failures and applies localTransform', () => {
  const fake = {
    getDrawableIDs: () => ['a', 'b', 'broken'],
    getDrawableVertices(id) {
      if (id === 'a') return new Float32Array([0, 0, 10, 0, 10, 20])
      if (id === 'b') return new Float32Array([-5, 10, 5, 10])
      throw new Error('broken drawable')
    },
    localTransform: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
  }
  const bounds = measureVisibleBounds(fake)
  assertBoundsClose(bounds, { minX: -5, minY: 0, maxX: 10, maxY: 20 })

  const scaled = measureVisibleBounds({
    ...fake,
    localTransform: { a: 0.5, b: 0, c: 0, d: 0.5, tx: 10, ty: -4 },
  })
  assertBoundsClose(scaled, { minX: 7.5, minY: -4, maxX: 15, maxY: 6 })
})

test('measureVisibleBounds returns null for empty or broken models', () => {
  assert.equal(measureVisibleBounds(null), null)
  assert.equal(measureVisibleBounds(undefined), null)
  assert.equal(measureVisibleBounds({}), null)
  assert.equal(measureVisibleBounds({ getDrawableIDs: () => [] }), null)
  assert.equal(
    measureVisibleBounds({
      getDrawableIDs: () => ['x'],
      getDrawableVertices: () => { throw new Error('no drawable') },
    }),
    null,
  )
  assert.equal(
    measureVisibleBounds({
      getDrawableIDs: () => ['x'],
      getDrawableVertices: () => [NaN, NaN],
    }),
    null,
  )
  const silent = console.warn
  console.warn = () => {}
  try {
    assert.equal(
      measureVisibleBounds({
        getDrawableIDs: () => { throw new Error('no ids') },
        getDrawableVertices: () => [0, 0, 1, 1],
      }),
      null,
    )
  } finally {
    console.warn = silent
  }
})

// ---------------------------------------------------------------------------
// Real Mark-kun moc3: bounds + fit against real Cubism data
// ---------------------------------------------------------------------------

test('real Mark-kun internal model: bounds and fit match raw moc3 geometry', async () => {
  const core = await waitForCubismCore()
  const pld = await import('pixi-live2d-display/cubism4')
  const json = JSON.parse(await readFile(new URL('../assets/models/mark/Mark.model3.json', import.meta.url), 'utf8'))
  json.url = 'mark/Mark.model3.json'
  const mocBytes = await readFile(new URL('../assets/models/mark/Mark.moc3', import.meta.url))
  const mocData = mocBytes.buffer.slice(mocBytes.byteOffset, mocBytes.byteOffset + mocBytes.byteLength)
  const moc = pld.CubismMoc.create(mocData)
  const coreModel = moc.createModel()
  const canvasInfo = coreModel.getModel().canvasinfo
  const settings = new pld.Cubism4ModelSettings(json)

  // Idle motion preloading tries XHR in Node and logs; silence it for this test.
  const warn = console.warn
  const log = console.log
  console.warn = () => {}
  console.log = () => {}
  let internalModel
  try {
    internalModel = new pld.Cubism4InternalModel(coreModel, settings, {})
    // Preloaded idle motions fail asynchronously in Node (no XMLHttpRequest);
    // wait for those log lines to pass before restoring console output.
    await new Promise(resolve => setTimeout(resolve, 100))
  } finally {
    console.warn = warn
    console.log = log
  }

  try {
    assert.equal(internalModel.originalWidth, canvasInfo.CanvasWidth)
    assert.equal(internalModel.originalHeight, canvasInfo.CanvasHeight)
    assert.equal(internalModel.pixelsPerUnit, canvasInfo.PixelsPerUnit)

    // Independent ground truth: apply Cubism4InternalModel's documented vertex
    // transform (pixelsPerUnit + centering) and localTransform to raw core data.
    const local = internalModel.localTransform
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (let index = 0; index < coreModel.getDrawableCount(); index += 1) {
      const raw = coreModel.getDrawableVertices(index)
      for (let i = 0; i + 1 < raw.length; i += 2) {
        const x = raw[i]
        const y = raw[i + 1]
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        const canvasX = x * internalModel.pixelsPerUnit + internalModel.originalWidth / 2
        const canvasY = -y * internalModel.pixelsPerUnit + internalModel.originalHeight / 2
        const px = local.a * canvasX + local.c * canvasY + local.tx
        const py = local.b * canvasX + local.d * canvasY + local.ty
        if (px < minX) minX = px
        if (px > maxX) maxX = px
        if (py < minY) minY = py
        if (py > maxY) maxY = py
      }
    }
    const expectedBounds = { minX, minY, maxX, maxY }

    const measured = measureVisibleBounds(internalModel)
    assertBoundsClose(measured, expectedBounds, 1e-3)

    // Sanity-check the actual Mark-kun values recorded during review.
    assertClose(measured.minX, 677.6906, 0.01)
    assertClose(measured.minY, 588.9484, 0.01)
    assertClose(measured.maxX, 1715.4465, 0.01)
    assertClose(measured.maxY, 2325, 0.01)

    const fit = computeFitTransform(measured, 240, 240, 0.04)
    assert.ok(fit !== null)
    assertClose(fit.height, 240 * 0.92, 1e-9)
    assertClose(fit.y + fit.scale * measured.maxY, 240 * 0.96, 1e-9)
    assertClose(fit.x + fit.scale * (measured.minX + measured.maxX) / 2, 120, 1e-9)
    assert.ok(fit.width <= 240 * 0.92 + 1e-9)

    // The real Mark-kun model is the reason the idle fallback matters.
    assert.deepEqual(listMotionGroups(settings.motions ?? {}), ['Idle'])
    assert.deepEqual(listExpressionNames(settings.expressions ?? []), [])
    assert.deepEqual(
      buildMotionCandidates(settings.motions ?? {}, { hitAreas: [], idleGroup: 'Idle', random: () => 0 }),
      ['Idle'],
    )
  } finally {
    try {
      internalModel.destroy()
    } catch {
      // Renderer teardown expects WebGL; ignore in Node.
    }
    try {
      moc.release()
    } catch {
      // Already released by the internal model.
    }
  }
})

// ---------------------------------------------------------------------------
// PetEngine lifecycle without WebGL
// ---------------------------------------------------------------------------

function makeFakeCanvas() {
  return {
    width: 240,
    height: 240,
    clientWidth: 240,
    clientHeight: 240,
    getContext: () => null,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 240, height: 240 }),
    addEventListener() {},
    removeEventListener() {},
  }
}

test('mount rejects with readable Chinese errors when canvas or WebGL is unavailable', async () => {
  const noCanvas = new PetEngine({})
  await assert.rejects(
    () => noCanvas.mount(),
    (error) => error.code === ENGINE_ERROR_CODES.NO_CANVAS && /canvas/.test(error.message) && /无法初始化/.test(error.message),
  )
  noCanvas.destroy()

  const noWebgl = new PetEngine({ canvas: makeFakeCanvas() })
  // Node exposes no WebGLRenderingContext, so this deterministically exercises
  // the WEBGL_UNAVAILABLE path (the UI maps this code to error.webgl).
  await assert.rejects(
    () => noWebgl.mount(),
    (error) => error.code === 'WEBGL_UNAVAILABLE' && /WebGL/.test(error.message) && /无法使用/.test(error.message),
  )
  assert.equal(noWebgl.isMounted, false)
  assert.equal(noWebgl.isReady, false)
  const status = noWebgl.getStatus()
  assert.equal(status.mounted, false)
  assert.equal(status.ready, false)
  assert.equal(status.destroyed, false)
  noWebgl.destroy()
})

test('setSize before mount is remembered for getStatus and ignored when invalid', () => {
  const engine = new PetEngine({ canvas: makeFakeCanvas() })
  assert.equal(engine.setSize(240, 180), true)
  assert.equal(engine.getStatus().width, 240)
  assert.equal(engine.getStatus().height, 180)
  assert.equal(engine.setSize(0, 100), false)
  assert.equal(engine.setSize(NaN, 100), false)
  assert.equal(engine.setSize(100, -1), false)
  assert.equal(engine.getStatus().width, 240)
  assert.equal(engine.getStatus().height, 180)
  engine.destroy()
})

test('setPaused / setFollowCursor are safe before mount', async () => {
  const engine = new PetEngine({ canvas: makeFakeCanvas() })
  assert.equal(engine.setPaused(true), true)
  assert.equal(engine.isPaused, true)
  assert.equal(engine.getStatus().paused, true)
  assert.equal(engine.setPaused(false), false)
  assert.equal(engine.isPaused, false)
  assert.equal(engine.setFollowCursor(false), false)
  assert.equal(engine.getStatus().followCursor, false)
  assert.equal(engine.setFollowCursor(true), true)
  assert.equal(engine.focusAt(10, 10), false)
  assert.deepEqual(await engine.interact(10, 10), { hitAreas: [], motionGroup: null, expression: null })
  engine.destroy()
})

test('loadModel validates entries before touching the renderer', async () => {
  const engine = new PetEngine({ canvas: makeFakeCanvas() })
  const rejectCode = async (options, code) => {
    await assert.rejects(() => engine.loadModel(options), (error) => {
      assert.equal(error.code, code)
      assert.match(error.message, /无法加载模型/)
      return true
    })
  }
  await rejectCode(undefined, ENGINE_ERROR_CODES.MODEL_INPUT_INVALID)
  await rejectCode({ files: [] }, ENGINE_ERROR_CODES.MODEL_INPUT_INVALID)
  await rejectCode({ files: [{ path: 'a', blob: 'not-a-blob' }] }, ENGINE_ERROR_CODES.MODEL_INPUT_INVALID)
  await rejectCode({ files: [{ path: '', blob: new Blob(['x']) }] }, ENGINE_ERROR_CODES.MODEL_INPUT_INVALID)
  await rejectCode({ files: [{ path: '../escape.model3.json', blob: new Blob(['x']) }] }, ENGINE_ERROR_CODES.MODEL_INPUT_INVALID)
  await rejectCode({ files: [{ path: '/abs.model3.json', blob: new Blob(['x']) }] }, ENGINE_ERROR_CODES.MODEL_INPUT_INVALID)
  assert.equal(engine.isLoading, false)
  engine.destroy()
})

test('loadModel with valid entries fails cleanly when WebGL cannot mount', async () => {
  const engine = new PetEngine({ canvas: makeFakeCanvas() })
  const files = [
    { path: 'mark/Mark.model3.json', blob: new Blob(['{}'], { type: 'application/json' }) },
    { path: 'mark/Mark.moc3', blob: new Blob([new Uint8Array([1, 2, 3])]) },
  ]
  await assert.rejects(
    () => engine.loadModel({ files, name: 'Mark-kun' }),
    (error) => error.code === 'WEBGL_UNAVAILABLE' && /WebGL/.test(error.message),
  )
  assert.equal(engine.isLoading, false)
  assert.equal(engine.isReady, false)
  assert.equal(engine.modelName, null)
  engine.destroy()
})

test('destroy is idempotent and terminal; all methods stay safe afterwards', async () => {
  const canvas = makeFakeCanvas()
  const engine = new PetEngine({ canvas })
  engine.destroy()
  engine.destroy()

  assert.equal(engine.isDestroyed, true)
  assert.equal(engine.isMounted, false)
  assert.equal(engine.isReady, false)
  assert.equal(engine._canvas, null, 'destroy must drop the canvas reference')
  assert.equal(engine.setSize(200, 200), false)
  assert.equal(engine.setPaused(true), true)
  assert.equal(engine.setPaused(false), false)
  assert.equal(engine.setFollowCursor(true), true)
  assert.equal(engine.focusAt(1, 2), false)
  assert.deepEqual(await engine.interact(1, 2), { hitAreas: [], motionGroup: null, expression: null })
  const status = engine.getStatus()
  assert.equal(status.destroyed, true)
  assert.equal(status.mounted, false)
  assert.equal(status.ready, false)
  assert.equal(status.modelName, null)
  assert.deepEqual(status.motionGroups, [])

  await assert.rejects(
    () => engine.mount(),
    (error) => error.code === ENGINE_ERROR_CODES.ENGINE_DESTROYED && /已销毁/.test(error.message),
  )
  await assert.rejects(
    () => engine.loadModel({ files: [{ path: 'a.model3.json', blob: new Blob(['x']) }] }),
    (error) => error.code === ENGINE_ERROR_CODES.ENGINE_DESTROYED,
  )
  assert.equal(engine.isLoading, false)
})

test('queued loadModel calls settle without unhandled rejections when mount fails', async () => {
  const engine = new PetEngine({ canvas: makeFakeCanvas() })
  const files = [{ path: 'a.model3.json', blob: new Blob(['{}']) }]
  const results = await Promise.allSettled([
    engine.loadModel({ files, name: 'A' }),
    engine.loadModel({ files, name: 'B' }),
  ])
  assert.equal(results.length, 2)
  for (const result of results) {
    assert.equal(result.status, 'rejected')
    assert.equal(result.reason.code, 'WEBGL_UNAVAILABLE')
  }
  assert.equal(engine.isLoading, false)
  engine.destroy()
})
