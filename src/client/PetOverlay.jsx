/**
 * The floating Live2D pet and its settings panel.
 *
 * This component owns the browser-side model library UI, pet interactions,
 * speech bubbles, and the imperative engine lifecycle. Session status arrives
 * through the `useMood` hook injected by the plugin entry.
 */
import * as React from 'react'
import { PetEngine } from './engine.js'
import { entriesFromFileList, entriesFromZip, normalizeModelEntries } from './model-import.js'
import { DEFAULT_MODEL_ZIP_BASE64, DEFAULT_MODEL_ZIP_NAME } from '../generated/default-model.js'
import {
  BUILTIN_MODEL_ID,
  BUILTIN_MODEL_NAME,
  OPACITY_MAX,
  OPACITY_MIN,
  SIZE_MAX,
  SIZE_MIN,
  deleteCustomModel,
  formatBytes,
  listCustomModels,
  loadCustomModelFiles,
  loadSettings,
  newCustomModelId,
  saveCustomModel,
  saveSettings,
  sanitizeSettings,
} from './storage.js'
import { CSS } from './styles.js'
import { computeBubbleLayout, computePanelLayout } from './panel-layout.js'
import { ERROR_KEYS, MOOD_KEYS, TAP_KEYS, en, zh } from './locales.js'
import {
  AlertIcon,
  ArchiveIcon,
  CheckIcon,
  CloseIcon,
  FolderIcon,
  PetFaceIcon,
  RefreshIcon,
  SettingsIcon,
  TrashIcon,
} from './icons.jsx'

const EDGE_MARGIN = 8
const MIN_PET_SIZE = 120
const DEFAULT_TAIL = 88
const IDLE_MOOD = Object.freeze({ mood: 'idle', sessionId: null })
// Codes whose localized title is already the complete user-facing message;
// showing the raw engine/storage detail would only duplicate or mix languages.
const DETAIL_FREE_ERROR_KEYS = new Set([
  'error.webgl',
  'error.storageUnavailable',
  'error.quotaExceeded',
  'error.storageFailed',
  'error.rendererFailed',
  'error.invalidInput',
  'error.modelLoadFailed',
  'error.settingsNotSaved',
])

function useIdleMood() {
  return IDLE_MOOD
}

function getViewport() {
  if (typeof window === 'undefined') return { width: 1024, height: 768 }
  return {
    width: Math.max(1, window.innerWidth || 1024),
    height: Math.max(1, window.innerHeight || 768),
  }
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function clampPosition(position, size, viewport) {
  return {
    x: clamp(position.x, EDGE_MARGIN, Math.max(EDGE_MARGIN, viewport.width - size - EDGE_MARGIN)),
    y: clamp(position.y, EDGE_MARGIN, Math.max(EDGE_MARGIN, viewport.height - size - EDGE_MARGIN)),
  }
}

function defaultPosition(size, viewport) {
  return clampPosition({
    x: viewport.width - size - 24,
    y: viewport.height - size - DEFAULT_TAIL,
  }, size, viewport)
}

function resolvePosition(settings, size, viewport) {
  if (typeof settings.x === 'number' && typeof settings.y === 'number') {
    return clampPosition({ x: settings.x, y: settings.y }, size, viewport)
  }
  return defaultPosition(size, viewport)
}

function effectivePetSize(settings, viewport) {
  const available = Math.max(MIN_PET_SIZE, Math.min(viewport.width - 16, viewport.height - 16))
  return Math.min(settings.size, available)
}

function fallbackTranslate(key, params) {
  const template = en[key] ?? zh[key] ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

function base64ToBytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

let defaultModelPromise

function getDefaultModel() {
  if (defaultModelPromise === undefined) {
    defaultModelPromise = (async () => {
      const bytes = base64ToBytes(DEFAULT_MODEL_ZIP_BASE64)
      const { entries } = await entriesFromZip(bytes.buffer, `${DEFAULT_MODEL_ZIP_NAME || 'mark'}.zip`)
      return normalizeModelEntries(entries, { fallbackName: BUILTIN_MODEL_NAME })
    })().catch((error) => {
      defaultModelPromise = undefined
      throw error
    })
  }
  return defaultModelPromise
}

function codedError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function localizeError(error, fallbackKey) {
  const code = typeof error?.code === 'string' ? error.code : ''
  const key = ERROR_KEYS[code] ?? fallbackKey
  const detail = DETAIL_FREE_ERROR_KEYS.has(key)
    ? null
    : (typeof error?.message === 'string' && error.message.trim() !== '' ? error.message : null)
  return { key, detail }
}

function ModelRow({
  id,
  name,
  metaText,
  selected,
  custom,
  busy,
  deleteArmed,
  t,
  onSelect,
  onDelete,
}) {
  return (
    <div className="l2dmate-model-row" data-selected={selected ? 'true' : 'false'}>
      <button
        type="button"
        className="l2dmate-model-pick"
        aria-pressed={selected}
        disabled={busy}
        onClick={() => onSelect(id)}
      >
        <span className="l2dmate-model-face" data-custom={custom ? 'true' : 'false'}>
          <PetFaceIcon size={18} />
        </span>
        <span className="l2dmate-model-text">
          <span className="l2dmate-model-name">{name}</span>
          <span className="l2dmate-model-meta">{metaText}</span>
        </span>
        {selected && (
          <span className="l2dmate-model-check" title={t('models.current')}>
            <CheckIcon />
          </span>
        )}
      </button>
      {custom && (
        <button
          type="button"
          className="l2dmate-model-delete"
          data-confirm={deleteArmed ? 'true' : 'false'}
          disabled={busy}
          aria-label={`${deleteArmed ? t('models.confirmDelete') : t('models.delete')} ${name}`}
          onClick={() => onDelete(id)}
        >
          {deleteArmed ? t('models.confirmDelete') : <TrashIcon />}
        </button>
      )}
    </div>
  )
}

function ToggleRow({ id, label, checked, onChange }) {
  const labelId = `${id}-label`
  return (
    <div className="l2dmate-toggle-row" onClick={() => onChange(!checked)}>
      <span id={labelId}>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        className="l2dmate-switch"
        onClick={(event) => {
          event.stopPropagation()
          onChange(!checked)
        }}
      />
    </div>
  )
}

/**
 * Render the pet overlay registered into `shell.overlay`.
 * @param {{ useMood?: Function, t?: Function }} props - Slot hook and locale seat.
 * @returns {React.ReactElement} Floating pet, settings panel, and collapsed chip.
 */
export function PetOverlay({ useMood, t }) {
  const translate = typeof t === 'function' ? t : fallbackTranslate
  const useMoodHook = typeof useMood === 'function' ? useMood : useIdleMood
  const moodSnapshot = useMoodHook(current => current)
  const mood = moodSnapshot?.mood ?? 'idle'

  const [settings, setSettings] = React.useState(() => loadSettings())
  const settingsRef = React.useRef(settings)
  const [viewport, setViewport] = React.useState(getViewport)
  const viewportRef = React.useRef(viewport)
  const [dragPos, setDragPos] = React.useState(null)
  const dragPosRef = React.useRef(null)
  const [dragging, setDragging] = React.useState(false)
  const [panelOpen, setPanelOpen] = React.useState(false)
  const [customModels, setCustomModels] = React.useState([])
  const customModelsRef = React.useRef(customModels)
  const [modelsLoaded, setModelsLoaded] = React.useState(false)
  const [importing, setImporting] = React.useState(null)
  const importingRef = React.useRef(null)
  const [feedback, setFeedback] = React.useState(null)
  const [storageError, setStorageError] = React.useState(null)
  const [settingsSaveFailed, setSettingsSaveFailed] = React.useState(false)
  const [deleteArmed, setDeleteArmed] = React.useState(null)
  const deleteTimerRef = React.useRef(null)
  const [bubble, setBubble] = React.useState(null)
  const bubbleRef = React.useRef(null)
  const bubbleTimerRef = React.useRef(null)
  const [dropActive, setDropActive] = React.useState(false)
  const [reloadNonce, setReloadNonce] = React.useState(0)
  const [mountNonce, setMountNonce] = React.useState(0)
  const [engineMounted, setEngineMounted] = React.useState(false)
  const [mountError, setMountError] = React.useState(null)
  const [modelError, setModelError] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [modelReady, setModelReady] = React.useState(false)

  const engineRef = React.useRef(null)
  const canvasRef = React.useRef(null)
  const surfaceRef = React.useRef(null)
  const gearRef = React.useRef(null)
  const closeBtnRef = React.useRef(null)
  const panelRef = React.useRef(null)
  const chipRef = React.useRef(null)
  const folderInputRef = React.useRef(null)
  const zipInputRef = React.useRef(null)
  const dragRef = React.useRef(null)
  const lastTapRef = React.useRef(null)
  const greetedRef = React.useRef(false)
  const prevMoodRef = React.useRef(mood)
  const moodRef = React.useRef(mood)
  const loadingRef = React.useRef(true)
  const modelReadyRef = React.useRef(false)
  const errorRef = React.useRef(null)
  const sizeRef = React.useRef(0)
  const restoreFocusRef = React.useRef(false)
  const focusChipRef = React.useRef(false)
  const loadSeqRef = React.useRef(0)
  const loadChainRef = React.useRef(Promise.resolve())
  const disposedRef = React.useRef(false)
  const idPrefix = React.useId()

  const size = effectivePetSize(settings, viewport)
  const resolvedPos = resolvePosition(settings, size, viewport)
  const panelVisible = panelOpen && !settings.collapsed
  const panelLayout = panelVisible ? computePanelLayout(viewport, size, resolvedPos) : null
  const displayPos = dragPos ?? panelLayout?.petPreviewPos ?? resolvedPos
  const bubbleLayout = computeBubbleLayout(viewport, size, displayPos)
  const engineError = mountError ?? modelError
  const engineErrorInfo = engineError === null ? null : localizeError(engineError, 'error.title')
  const busy = importing !== null

  settingsRef.current = settings
  viewportRef.current = viewport
  sizeRef.current = size
  customModelsRef.current = customModels
  moodRef.current = mood
  loadingRef.current = loading
  modelReadyRef.current = modelReady
  errorRef.current = engineError

  const updateSettings = React.useCallback((patch) => {
    const next = sanitizeSettings({ ...settingsRef.current, ...patch })
    settingsRef.current = next
    setSettingsSaveFailed(!saveSettings(next))
    setSettings(next)
  }, [])

  const hideBubble = React.useCallback(() => {
    if (bubbleTimerRef.current !== null) {
      clearTimeout(bubbleTimerRef.current)
      bubbleTimerRef.current = null
    }
    bubbleRef.current = null
    setBubble(null)
  }, [])

  const showBubble = React.useCallback((key, duration = 3600, source = 'tap') => {
    if (bubbleTimerRef.current !== null) clearTimeout(bubbleTimerRef.current)
    const next = { key, source, id: Date.now() + Math.random() }
    bubbleRef.current = next
    setBubble(next)
    bubbleTimerRef.current = setTimeout(() => {
      bubbleTimerRef.current = null
      if (bubbleRef.current?.id === next.id) {
        bubbleRef.current = null
        setBubble(null)
      }
    }, duration)
  }, [])

  const clearDeleteArmed = React.useCallback(() => {
    if (deleteTimerRef.current !== null) {
      clearTimeout(deleteTimerRef.current)
      deleteTimerRef.current = null
    }
    setDeleteArmed(null)
  }, [])

  const closePanel = React.useCallback((restoreFocus = true) => {
    restoreFocusRef.current = restoreFocus
    setPanelOpen(false)
    clearDeleteArmed()
  }, [clearDeleteArmed])

  const openPanel = React.useCallback(() => {
    setPanelOpen(true)
  }, [])

  // Engine lifecycle: one PIXI application per mounted overlay.
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return undefined
    let cancelled = false
    setEngineMounted(false)
    setMountError(null)
    setLoading(true)
    const engine = new PetEngine({ canvas })
    engineRef.current = engine
    ;(async () => {
      try {
        await engine.mount()
        if (cancelled) return
        setEngineMounted(true)
      } catch (error) {
        if (cancelled) return
        setMountError(error)
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
      if (engineRef.current === engine) engineRef.current = null
      try {
        engine.destroy()
      } catch (error) {
        console.error('[live2d-mate] engine cleanup failed', error)
      }
    }
  }, [mountNonce])

  React.useEffect(() => {
    disposedRef.current = false
    return () => {
      disposedRef.current = true
    }
  }, [])

  React.useEffect(() => {
    const onResize = () => setViewport(getViewport())
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [])

  React.useEffect(() => {
    const input = folderInputRef.current
    if (input !== null) input.setAttribute('webkitdirectory', '')
  }, [])

  React.useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const rows = await listCustomModels()
        if (!cancelled) setCustomModels(rows)
      } catch (error) {
        if (!cancelled) setStorageError(error)
      } finally {
        if (!cancelled) setModelsLoaded(true)
      }
    })()
    return () => { cancelled = true }
  }, [])

  // Load the selected model through a serialized chain so fast switches settle
  // on the latest selection.
  React.useEffect(() => {
    if (!engineMounted) return undefined
    const engine = engineRef.current
    if (engine === null) return undefined
    const seq = ++loadSeqRef.current
    let cancelled = false
    setLoading(true)
    setModelError(null)
    setModelReady(false)

    const run = async () => {
      if (cancelled || seq !== loadSeqRef.current || disposedRef.current) return
      try {
        const modelId = settingsRef.current.modelId
        let files
        if (modelId === BUILTIN_MODEL_ID) {
          files = (await getDefaultModel()).files
        } else {
          let stored = null
          try {
            stored = await loadCustomModelFiles(modelId)
          } catch (error) {
            if (!cancelled) setStorageError(error)
          }
          if (stored === null || stored.length === 0) {
            if (!cancelled && seq === loadSeqRef.current) updateSettings({ modelId: BUILTIN_MODEL_ID })
            return
          }
          files = stored
        }
        if (cancelled || seq !== loadSeqRef.current || disposedRef.current) return
        const customName = customModelsRef.current.find(model => model.id === modelId)?.name
        const name = modelId === BUILTIN_MODEL_ID ? BUILTIN_MODEL_NAME : (customName ?? 'Custom model')
        await engine.loadModel({ files, name })
        if (cancelled || seq !== loadSeqRef.current || disposedRef.current) return
        setModelReady(true)
        setLoading(false)
        if (!greetedRef.current) {
          greetedRef.current = true
          if (settingsRef.current.speech && moodRef.current?.mood === 'idle') {
            showBubble('greeting', 3600, 'greeting')
          }
        }
      } catch (error) {
        if (cancelled || seq !== loadSeqRef.current || disposedRef.current) return
        setModelError(error)
        setModelReady(false)
        setLoading(false)
      }
    }
    loadChainRef.current = loadChainRef.current.then(run, run)
    return () => { cancelled = true }
  }, [engineMounted, settings.modelId, reloadNonce, showBubble, updateSettings])

  React.useEffect(() => {
    if (!engineMounted) return undefined
    const engine = engineRef.current
    if (engine === null) return undefined
    engine.setFollowCursor?.(settings.followCursor)
    return undefined
  }, [engineMounted, settings.followCursor])

  React.useEffect(() => {
    if (!engineMounted) return undefined
    const engine = engineRef.current
    if (engine === null) return undefined
    engine.setSize(size, size)
    return undefined
  }, [engineMounted, size])

  React.useEffect(() => {
    if (!engineMounted) return undefined
    const engine = engineRef.current
    if (engine === null) return undefined
    const sync = () => {
      engine.setPaused?.(settingsRef.current.collapsed || document.visibilityState === 'hidden')
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [engineMounted, settings.collapsed])

  React.useEffect(() => {
    if (!settings.speech) hideBubble()
  }, [settings.speech, hideBubble])

  React.useEffect(() => {
    if (settings.collapsed) {
      hideBubble()
      setPanelOpen(false)
      setFeedback(null)
      if (focusChipRef.current) {
        focusChipRef.current = false
        chipRef.current?.focus()
      }
    }
  }, [settings.collapsed, hideBubble])

  React.useEffect(() => {
    const previous = prevMoodRef.current
    prevMoodRef.current = mood
    if (mood === previous) return
    if (settingsRef.current.collapsed) {
      if (bubbleRef.current?.source === 'mood') hideBubble()
      return
    }
    if (!settingsRef.current.reactToStatus || !settingsRef.current.speech) {
      if (bubbleRef.current?.source === 'mood') hideBubble()
      return
    }
    if (mood === 'idle') {
      // DSH hides the unread flag for the open, focused Session, so the end of
      // a viewed turn arrives as working -> idle without saying whether it
      // succeeded, failed, or was stopped. Stay neutral instead of claiming
      // success; a real unread completion still uses the "done" mood above.
      if (previous === 'working') showBubble('moodFinished', 5200, 'mood')
      else if (bubbleRef.current?.source === 'mood') hideBubble()
      return
    }
    const key = MOOD_KEYS[mood]
    if (key !== undefined) showBubble(key, 5200, 'mood')
  }, [mood, showBubble, hideBubble])

  React.useEffect(() => {
    if (settings.reactToStatus) return
    if (bubbleRef.current?.source === 'mood') hideBubble()
  }, [settings.reactToStatus, hideBubble])

  React.useEffect(() => {
    if (!panelVisible) return undefined
    const timer = setTimeout(() => closeBtnRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [panelVisible])

  React.useEffect(() => {
    if (panelVisible) return undefined
    if (restoreFocusRef.current) {
      restoreFocusRef.current = false
      if (!settings.collapsed) gearRef.current?.focus()
    }
    return undefined
  }, [panelVisible, settings.collapsed])

  React.useEffect(() => {
    if (!panelVisible) return undefined
    const onPointerDown = (event) => {
      const target = event.target
      if (panelRef.current?.contains(target) || gearRef.current?.contains(target)) return
      closePanel(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [panelVisible, closePanel])

  React.useEffect(() => () => {
    if (bubbleTimerRef.current !== null) clearTimeout(bubbleTimerRef.current)
    if (deleteTimerRef.current !== null) clearTimeout(deleteTimerRef.current)
  }, [])

  const setDragPosition = (position) => {
    dragPosRef.current = position
    setDragPos(position)
  }

  const triggerInteraction = (clientX, clientY) => {
    const engine = engineRef.current
    if (engine === null || loadingRef.current || errorRef.current !== null || !modelReadyRef.current) return
    void Promise.resolve(engine.interact(clientX, clientY)).catch((error) => {
      console.error('[live2d-mate] interaction failed', error)
    })
    if (settingsRef.current.speech) {
      const choices = TAP_KEYS.filter(key => key !== lastTapRef.current)
      const key = choices[Math.floor(Math.random() * choices.length)] ?? TAP_KEYS[0]
      lastTapRef.current = key
      showBubble(key, 3200, 'tap')
    }
  }

  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    // While the settings panel is open the first pointer press outside it
    // closes the panel (handled by the document listener) instead of dragging
    // the preview-shifted pet and making it jump back to its saved position.
    if (panelVisible) return
    if (event.target?.closest?.('.l2dmate-gear, .l2dmate-error, .l2dmate-panel')) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: displayPos.x,
      originY: displayPos.y,
      moved: false,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture is best effort; dragging still works inside the surface.
    }
    setDragging(true)
  }

  const onPointerMove = (event) => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    setDragPosition(clampPosition({
      x: drag.originX + dx,
      y: drag.originY + dy,
    }, sizeRef.current, viewportRef.current))
    event.preventDefault()
  }

  const finishDrag = (event, cancelled) => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch {
      // The pointer may already be released.
    }
    setDragging(false)
    if (cancelled) {
      setDragPosition(null)
      return
    }
    if (drag.moved) {
      const finalPosition = dragPosRef.current ?? { x: drag.originX, y: drag.originY }
      dragPosRef.current = null
      setDragPos(null)
      updateSettings({ x: finalPosition.x, y: finalPosition.y })
      return
    }
    triggerInteraction(event.clientX, event.clientY)
  }

  const onLostPointerCapture = (event) => {
    if (dragRef.current?.pointerId !== event.pointerId) return
    dragRef.current = null
    dragPosRef.current = null
    setDragPos(null)
    setDragging(false)
  }

  const onKeyDown = (event) => {
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      const step = event.shiftKey ? 40 : 16
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
      const next = clampPosition({
        x: resolvedPos.x + dx,
        y: resolvedPos.y + dy,
      }, sizeRef.current, viewportRef.current)
      updateSettings({ x: next.x, y: next.y })
      return
    }
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (!modelReady || engineError !== null) return
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    triggerInteraction(rect.left + rect.width / 2, rect.top + rect.height / 2)
  }

  // Assistive technologies activate a role=button element with a click whose
  // detail is 0 (no pointer gesture). Pointer clicks are handled by the
  // pointerup path above, so only this synthetic form needs a click handler.
  const onSurfaceClick = (event) => {
    if (event.detail !== 0 || panelVisible) return
    if (!modelReady || engineError !== null) return
    const rect = event.currentTarget.getBoundingClientRect()
    triggerInteraction(rect.left + rect.width / 2, rect.top + rect.height / 2)
  }

  const onPanelKeyDown = (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    closePanel(true)
  }

  const resetPosition = () => {
    dragPosRef.current = null
    setDragPos(null)
    updateSettings({ x: null, y: null })
  }

  const hidePet = () => {
    clearDeleteArmed()
    dragPosRef.current = null
    setDragPos(null)
    focusChipRef.current = true
    setPanelOpen(false)
    setFeedback(null)
    updateSettings({ collapsed: true })
  }

  const restorePet = () => {
    updateSettings({ collapsed: false })
    requestAnimationFrame(() => surfaceRef.current?.focus())
  }

  const retry = () => {
    if (mountError !== null) {
      setMountError(null)
      setLoading(true)
      setMountNonce(value => value + 1)
      return
    }
    setReloadNonce(value => value + 1)
  }

  const selectModel = (id) => {
    if (importingRef.current !== null || id === settingsRef.current.modelId) return
    setFeedback(null)
    updateSettings({ modelId: id, collapsed: false })
  }

  const runImport = async (kind, loader) => {
    if (importingRef.current !== null) return
    importingRef.current = kind
    setImporting(kind)
    setFeedback(null)
    try {
      const { entries, nameHint } = await loader()
      if (!Array.isArray(entries) || entries.length === 0) {
        throw codedError('EMPTY_INPUT', 'No model files were selected.')
      }
      const normalized = await normalizeModelEntries(entries, { fallbackName: nameHint })
      const id = newCustomModelId()
      const meta = {
        id,
        name: normalized.name,
        modelFile: normalized.modelFile ?? '',
        fileCount: normalized.files.length,
        totalBytes: normalized.totalBytes ?? normalized.files.reduce((sum, file) => sum + (file.blob?.size ?? 0), 0),
        addedAt: Date.now(),
      }
      await saveCustomModel(meta, normalized.files)
      setCustomModels((previous) => [...previous, meta].sort((left, right) => left.addedAt - right.addedAt))
      setFeedback({
        tone: 'success',
        key: 'models.importSuccess',
        detail: normalized.name,
        warnings: Array.isArray(normalized.warnings) ? normalized.warnings.length : 0,
      })
      updateSettings({ modelId: id, collapsed: false })
      panelRef.current?.scrollTo?.({ top: 0 })
    } catch (error) {
      const localized = localizeError(error, 'models.importFailed')
      setFeedback({
        tone: 'error',
        key: localized.key,
        detail: localized.detail,
        technical: true,
      })
      panelRef.current?.scrollTo?.({ top: 0 })
    } finally {
      importingRef.current = null
      setImporting(null)
    }
  }

  const onFolderChange = (event) => {
    const input = event.currentTarget
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (files.length === 0) return
    void runImport('folder', () => entriesFromFileList(files))
  }

  const onZipChange = (event) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (file === undefined) return
    void runImport('zip', async () => entriesFromZip(await file.arrayBuffer(), file.name))
  }

  // File drags are handled entirely inside the panel: stopping propagation
  // keeps the host's document-level attachment drop handler from uploading the
  // same ZIP to the conversation, and keeping zip imports local preserves the
  // "model files are never uploaded" promise.
  const isFileDrag = (event) => {
    const types = Array.from(event.dataTransfer?.types ?? [])
    return types.includes('Files')
  }

  const onDragEnter = (event) => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    event.stopPropagation()
    if (!dropActive) setDropActive(true)
  }

  const onDragOver = (event) => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
    if (!dropActive) setDropActive(true)
  }

  const onDragLeave = (event) => {
    if (!isFileDrag(event)) return
    event.stopPropagation()
    if (event.currentTarget.contains(event.relatedTarget)) return
    setDropActive(false)
  }

  const onDrop = (event) => {
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (!isFileDrag(event) && files.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    setDropActive(false)
    const zip = files.find(file => /\.zip$/i.test(file.name))
    if (zip === undefined) {
      setFeedback({ tone: 'error', key: 'error.unsupportedInput', detail: null })
      return
    }
    void runImport('drop', async () => entriesFromZip(await zip.arrayBuffer(), zip.name))
  }

  const handleDelete = async (id) => {
    if (importingRef.current !== null) return
    if (deleteArmed !== id) {
      if (deleteTimerRef.current !== null) clearTimeout(deleteTimerRef.current)
      setDeleteArmed(id)
      deleteTimerRef.current = setTimeout(() => {
        deleteTimerRef.current = null
        setDeleteArmed(null)
      }, 4000)
      return
    }
    clearDeleteArmed()
    try {
      await deleteCustomModel(id)
      setCustomModels(previous => previous.filter(model => model.id !== id))
      if (settingsRef.current.modelId === id) {
        updateSettings({ modelId: BUILTIN_MODEL_ID })
      }
      setFeedback(null)
    } catch (error) {
      const localized = localizeError(error, 'models.deleteFailed')
      setFeedback({
        tone: 'error',
        key: localized.key,
        detail: localized.detail,
        technical: true,
      })
    }
  }

  const modelMetaText = (model) => {
    const selected = model.id === settings.modelId
    if (model.id === BUILTIN_MODEL_ID) {
      return selected
        ? `${translate('models.current')} · ${translate('models.builtin')}`
        : translate('models.builtin')
    }
    const details = translate('models.meta', {
      count: model.fileCount ?? 0,
      size: formatBytes(model.totalBytes ?? 0),
    })
    return selected ? `${translate('models.current')} · ${details}` : details
  }

  const totalCustom = customModels.length
  const folderInputId = `${idPrefix}-folder`
  const zipInputId = `${idPrefix}-zip`
  const panelTitleId = `${idPrefix}-title`
  const storageErrorInfo = storageError === null ? null : localizeError(storageError, 'error.storageUnavailable')
  const visibleError = engineErrorInfo === null
    ? null
    : {
        title: translate(engineErrorInfo.key),
        detail: engineErrorInfo.detail === null || engineErrorInfo.detail === translate(engineErrorInfo.key)
          ? null
          : engineErrorInfo.detail,
      }

  return (
    <>
      <style>{CSS}</style>
      <div
        className="l2dmate-root"
        style={{
          left: displayPos.x,
          top: displayPos.y,
          width: size,
          height: size,
          display: settings.collapsed ? 'none' : undefined,
          pointerEvents: 'none',
        }}
      >
        {bubble !== null && (
          <div
            key={bubble.id}
            className="l2dmate-bubble"
            data-placement={bubbleLayout.placement}
            style={{ maxWidth: bubbleLayout.maxWidth }}
            role="status"
            aria-live="polite"
            tabIndex={0}
            title={translate('dismissBubble')}
            onClick={hideBubble}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Escape') return
              event.preventDefault()
              event.stopPropagation()
              hideBubble()
            }}
          >
            {translate(bubble.key)}
          </div>
        )}

        <div
          ref={surfaceRef}
          className="l2dmate-surface"
          role="button"
          tabIndex={engineError === null ? 0 : -1}
          aria-label={translate(engineError === null ? 'petLabel' : 'petLabelError')}
          aria-disabled={loading || engineError !== null ? 'true' : undefined}
          data-dragging={dragging ? 'true' : 'false'}
          data-disabled={engineError !== null ? 'true' : 'false'}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => finishDrag(event, false)}
          onPointerCancel={(event) => finishDrag(event, true)}
          onLostPointerCapture={onLostPointerCapture}
          onClick={onSurfaceClick}
          onKeyDown={onKeyDown}
        >
          <canvas
            key={`l2dmate-canvas-${mountNonce}`}
            ref={canvasRef}
            className="l2dmate-canvas"
            style={{ opacity: settings.opacity }}
            aria-hidden="true"
          />
          {loading && engineError === null && (
            <div className="l2dmate-loading" role="status">
              <span className="l2dmate-spinner" aria-hidden="true" />
              <span>{translate('loading')}</span>
            </div>
          )}
        </div>

        {visibleError !== null && (
          <div className="l2dmate-error" role="alert">
            <div className="l2dmate-error-icon" aria-hidden="true">
              <AlertIcon size={18} />
            </div>
            <p className="l2dmate-error-title">{visibleError.title}</p>
            {visibleError.detail !== null && (
              <details className="l2dmate-details">
                <summary>{translate('error.technical')}</summary>
                <p className="l2dmate-error-detail">{visibleError.detail}</p>
              </details>
            )}
            <div className="l2dmate-error-actions">
              <button type="button" className="l2dmate-btn" data-variant="primary" onClick={retry}>
                <RefreshIcon />
                {translate('error.retry')}
              </button>
              <button type="button" className="l2dmate-btn" data-variant="ghost" onClick={openPanel}>
                {translate('error.openSettings')}
              </button>
            </div>
          </div>
        )}

        <button
          ref={gearRef}
          type="button"
          className="l2dmate-gear"
          aria-label={translate('openSettings')}
          aria-haspopup="dialog"
          aria-expanded={panelVisible}
          title={translate('openSettings')}
          onClick={() => {
            if (panelVisible) closePanel(false)
            else openPanel()
          }}
        >
          <SettingsIcon size={17} />
        </button>

        {panelVisible && (
          <div
            ref={panelRef}
            className="l2dmate-panel"
            role="dialog"
            aria-modal="false"
            aria-labelledby={panelTitleId}
            style={panelLayout?.panelStyle}
            onKeyDown={onPanelKeyDown}
            onDragEnter={onDragEnter}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
          >
            <div className="l2dmate-panel-head">
              <div>
                <h2 id={panelTitleId} className="l2dmate-panel-title">{translate('title')}</h2>
                <p className="l2dmate-panel-subtitle">{translate('subtitle')}</p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                className="l2dmate-icon-btn"
                aria-label={translate('closeSettings')}
                title={translate('closeSettings')}
                onClick={() => closePanel(true)}
              >
                <CloseIcon size={17} />
              </button>
            </div>

            {feedback !== null && (
              <div
                className="l2dmate-feedback"
                data-tone={feedback.tone}
                role={feedback.tone === 'error' ? 'alert' : 'status'}
                style={{ marginTop: 12 }}
              >
                <div>
                  <strong>{translate(feedback.key)}</strong>
                  {feedback.tone === 'success' && feedback.detail !== undefined && (
                    <span className="l2dmate-feedback-detail">{feedback.detail}</span>
                  )}
                  {feedback.tone === 'success' && (feedback.warnings ?? 0) > 0 && (
                    <span className="l2dmate-feedback-detail">
                      {translate('models.importWarnings', { count: feedback.warnings })}
                    </span>
                  )}
                  {feedback.tone !== 'success' && feedback.detail !== null && feedback.detail !== undefined && (
                    <details className="l2dmate-details">
                      <summary>{translate('error.technical')}</summary>
                      <span className="l2dmate-feedback-detail">{feedback.detail}</span>
                    </details>
                  )}
                </div>
              </div>
            )}
            {feedback === null && storageErrorInfo !== null && (
              <div className="l2dmate-feedback" data-tone="error" role="alert" style={{ marginTop: 12 }}>
                <div>
                  <strong>{translate(storageErrorInfo.key)}</strong>
                  {storageErrorInfo.detail !== null && (
                    <details className="l2dmate-details">
                      <summary>{translate('error.technical')}</summary>
                      <span className="l2dmate-feedback-detail">{storageErrorInfo.detail}</span>
                    </details>
                  )}
                </div>
              </div>
            )}
            {settingsSaveFailed && (
              <div className="l2dmate-feedback" data-tone="error" role="status" style={{ marginTop: 12 }}>
                <div>
                  <strong>{translate('error.settingsNotSaved')}</strong>
                </div>
              </div>
            )}
            {visibleError !== null && (
              <div className="l2dmate-feedback" data-tone="error" role="alert" style={{ marginTop: 12 }}>
                <div>
                  <strong>{visibleError.title}</strong>
                  {visibleError.detail !== null && (
                    <details className="l2dmate-details">
                      <summary>{translate('error.technical')}</summary>
                      <span className="l2dmate-feedback-detail">{visibleError.detail}</span>
                    </details>
                  )}
                </div>
              </div>
            )}

            <section className="l2dmate-section" aria-labelledby={`${idPrefix}-models`}>
              <h3 id={`${idPrefix}-models`} className="l2dmate-section-title">{translate('section.models')}</h3>
              <p className="l2dmate-hint">{translate('models.hint')}</p>
              <div className="l2dmate-model-list" role="group" aria-label={translate('section.models')}>
                <ModelRow
                  id={BUILTIN_MODEL_ID}
                  name={BUILTIN_MODEL_NAME}
                  metaText={modelMetaText({ id: BUILTIN_MODEL_ID })}
                  selected={settings.modelId === BUILTIN_MODEL_ID}
                  custom={false}
                  busy={busy}
                  deleteArmed={false}
                  t={translate}
                  onSelect={selectModel}
                  onDelete={handleDelete}
                />
                {customModels.map(model => (
                  <ModelRow
                    key={model.id}
                    id={model.id}
                    name={model.name}
                    metaText={modelMetaText(model)}
                    selected={settings.modelId === model.id}
                    custom
                    busy={busy}
                    deleteArmed={deleteArmed === model.id}
                    t={translate}
                    onSelect={selectModel}
                    onDelete={handleDelete}
                  />
                ))}
                {modelsLoaded && totalCustom === 0 && (
                  <p className="l2dmate-hint">{translate('models.empty')}</p>
                )}
              </div>
              <div className="l2dmate-import-row">
                <button
                  type="button"
                  className="l2dmate-btn"
                  disabled={busy}
                  onClick={() => folderInputRef.current?.click()}
                >
                  <FolderIcon />
                  {busy ? translate('models.importing') : translate('models.importFolder')}
                </button>
                <button
                  type="button"
                  className="l2dmate-btn"
                  disabled={busy}
                  onClick={() => zipInputRef.current?.click()}
                >
                  <ArchiveIcon />
                  {busy ? translate('models.importing') : translate('models.importZip')}
                </button>
              </div>
              <div className="l2dmate-drop" data-active={dropActive ? 'true' : 'false'}>
                {dropActive ? translate('models.dropActive') : translate('models.dropHint')}
              </div>
              <p className="l2dmate-hint">{translate('models.supported')}</p>
            </section>

            <section className="l2dmate-section" aria-labelledby={`${idPrefix}-appearance`}>
              <h3 id={`${idPrefix}-appearance`} className="l2dmate-section-title">{translate('section.appearance')}</h3>
              <div className="l2dmate-slider-row">
                <label className="l2dmate-slider-label" htmlFor={`${idPrefix}-size`}>
                  <span>{translate('appearance.size')}</span>
                  <span className="l2dmate-slider-value">
                    {translate('appearance.sizeValue', { value: size })}
                  </span>
                </label>
                <input
                  id={`${idPrefix}-size`}
                  className="l2dmate-range"
                  type="range"
                  min={SIZE_MIN}
                  max={SIZE_MAX}
                  step={10}
                  value={settings.size}
                  onChange={(event) => updateSettings({ size: Number(event.currentTarget.value) })}
                />
              </div>
              <div className="l2dmate-slider-row">
                <label className="l2dmate-slider-label" htmlFor={`${idPrefix}-opacity`}>
                  <span>{translate('appearance.opacity')}</span>
                  <span className="l2dmate-slider-value">
                    {translate('appearance.opacityValue', { value: Math.round(settings.opacity * 100) })}
                  </span>
                </label>
                <input
                  id={`${idPrefix}-opacity`}
                  className="l2dmate-range"
                  type="range"
                  min={Math.round(OPACITY_MIN * 100)}
                  max={Math.round(OPACITY_MAX * 100)}
                  step={5}
                  value={Math.round(settings.opacity * 100)}
                  onChange={(event) => updateSettings({ opacity: Number(event.currentTarget.value) / 100 })}
                />
              </div>
              <ToggleRow
                id={`${idPrefix}-speech`}
                label={translate('appearance.speech')}
                checked={settings.speech}
                onChange={(value) => updateSettings({ speech: value })}
              />
              <ToggleRow
                id={`${idPrefix}-follow`}
                label={translate('appearance.followCursor')}
                checked={settings.followCursor}
                onChange={(value) => {
                  updateSettings({ followCursor: value })
                  engineRef.current?.setFollowCursor?.(value)
                }}
              />
              <ToggleRow
                id={`${idPrefix}-status`}
                label={translate('appearance.reactToStatus')}
                checked={settings.reactToStatus}
                onChange={(value) => updateSettings({ reactToStatus: value })}
              />
            </section>

            <section className="l2dmate-section" aria-labelledby={`${idPrefix}-position`}>
              <h3 id={`${idPrefix}-position`} className="l2dmate-section-title">{translate('section.position')}</h3>
              <p className="l2dmate-hint">{translate('position.hint')}</p>
              <div className="l2dmate-actions-row">
                <button type="button" className="l2dmate-btn" onClick={resetPosition}>
                  <RefreshIcon />
                  {translate('position.reset')}
                </button>
                <button type="button" className="l2dmate-btn" data-variant="ghost" onClick={hidePet}>
                  {translate('position.hide')}
                </button>
              </div>
            </section>

            <section className="l2dmate-section" aria-labelledby={`${idPrefix}-about`}>
              <h3 id={`${idPrefix}-about`} className="l2dmate-section-title">{translate('section.about')}</h3>
              <div className="l2dmate-about">
                <p>{translate('about.text')}</p>
                <p className="l2dmate-credits">{translate('about.credits')}</p>
              </div>
            </section>
          </div>
        )}

        <input
          ref={folderInputRef}
          id={folderInputId}
          type="file"
          multiple
          webkitdirectory=""
          style={{ display: 'none' }}
          tabIndex={-1}
          aria-hidden="true"
          onChange={onFolderChange}
        />
        <input
          ref={zipInputRef}
          id={zipInputId}
          type="file"
          accept=".zip,application/zip"
          style={{ display: 'none' }}
          tabIndex={-1}
          aria-hidden="true"
          onChange={onZipChange}
        />
      </div>

      {settings.collapsed && (
        <button
          ref={chipRef}
          type="button"
          className="l2dmate-chip"
          aria-label={`${translate('title')} · ${translate('restorePet')}`}
          title={translate('restorePet')}
          onClick={restorePet}
        >
          <PetFaceIcon size={18} />
          <span>{translate('title')}</span>
        </button>
      )}
    </>
  )
}
