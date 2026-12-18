/**
 * Placement helpers for the pet overlay and its settings panel.
 *
 * The panel is a floating popover inside the pet's overlay layer. On wide
 * screens it sits beside the pet so the model stays visible while sliders
 * change it; on narrow screens it docks to the top and the pet preview moves
 * to the remaining space below. Every helper is pure and safe with missing or
 * non-finite viewport values.
 */

export const PANEL_WIDTH = 360
export const PANEL_GAP = 16
export const VIEWPORT_MARGIN = 12
export const NARROW_SCREEN = 760
export const PET_EDGE_MARGIN = 8

function finite(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function normalizeViewport(viewport) {
  return {
    width: Math.max(1, finite(viewport?.width, 1024)),
    height: Math.max(1, finite(viewport?.height, 768)),
  }
}

function clampPetPosition(position, size, viewport) {
  return {
    x: clamp(finite(position?.x, PET_EDGE_MARGIN), PET_EDGE_MARGIN, Math.max(PET_EDGE_MARGIN, viewport.width - size - PET_EDGE_MARGIN)),
    y: clamp(finite(position?.y, PET_EDGE_MARGIN), PET_EDGE_MARGIN, Math.max(PET_EDGE_MARGIN, viewport.height - size - PET_EDGE_MARGIN)),
  }
}

/**
 * Place the settings panel and compute where the pet should preview while the
 * panel is open. The returned `panelStyle` is applied inline over the base CSS.
 *
 * @param {{width: number, height: number}} viewport - Viewport in CSS pixels.
 * @param {number} size - Rendered pet size in CSS pixels.
 * @param {{x: number, y: number}} petPosition - The pet's saved/current position.
 * @returns {{panelStyle: Record<string, string | number>, petPreviewPos: {x: number, y: number}}}
 */
export function computePanelLayout(viewport, size, petPosition) {
  const area = normalizeViewport(viewport)
  const petSize = Math.max(1, Math.min(finite(size, 240), Math.max(1, Math.min(area.width - 16, area.height - 16))))
  const pet = clampPetPosition(petPosition, petSize, area)

  if (area.width < NARROW_SCREEN) {
    const maxHeight = Math.max(
      200,
      Math.min(
        Math.floor(area.height * 0.56),
        area.height - petSize - 40,
      ),
    )
    const panelTop = VIEWPORT_MARGIN
    const previewTop = panelTop + maxHeight + PANEL_GAP
    const maxY = Math.max(PET_EDGE_MARGIN, area.height - petSize - PET_EDGE_MARGIN)
    return {
      panelStyle: {
        left: VIEWPORT_MARGIN,
        right: VIEWPORT_MARGIN,
        top: panelTop,
        bottom: 'auto',
        width: 'auto',
        maxHeight,
      },
      petPreviewPos: clampPetPosition({
        x: pet.x,
        y: clamp(Math.max(pet.y, previewTop), PET_EDGE_MARGIN, maxY),
      }, petSize, area),
    }
  }

  const panelWidth = Math.min(PANEL_WIDTH, area.width - 2 * VIEWPORT_MARGIN)
  const panelHeight = Math.min(640, area.height - 2 * VIEWPORT_MARGIN)
  const petCenter = pet.x + petSize / 2
  const leftOfPet = pet.x - PANEL_GAP - panelWidth
  const rightOfPet = pet.x + petSize + PANEL_GAP
  const desiredLeft = petCenter >= area.width / 2 ? leftOfPet : rightOfPet
  const left = clamp(desiredLeft, VIEWPORT_MARGIN, Math.max(VIEWPORT_MARGIN, area.width - VIEWPORT_MARGIN - panelWidth))
  const panelRight = left + panelWidth

  let previewX = pet.x
  const overlapsPanel = previewX < panelRight + PANEL_GAP && previewX + petSize > left - PANEL_GAP
  if (overlapsPanel) {
    previewX = left <= VIEWPORT_MARGIN
      ? panelRight + PANEL_GAP
      : left - PANEL_GAP - petSize
  }

  return {
    panelStyle: {
      left,
      right: 'auto',
      top: 'auto',
      bottom: VIEWPORT_MARGIN,
      width: panelWidth,
      maxHeight: panelHeight,
    },
    petPreviewPos: clampPetPosition({ x: previewX, y: pet.y }, petSize, area),
  }
}

/**
 * Compute the speech bubble's max width and placement so it stays on screen
 * when the pet is near a viewport edge.
 *
 * @param {{width: number, height: number}} viewport - Viewport in CSS pixels.
 * @param {number} size - Rendered pet size in CSS pixels.
 * @param {{x: number, y: number}} petPosition - Current on-screen pet position.
 * @returns {{maxWidth: number, placement: 'top' | 'bottom'}}
 */
export function computeBubbleLayout(viewport, size, petPosition) {
  const area = normalizeViewport(viewport)
  const petSize = Math.max(1, finite(size, 240))
  const x = finite(petPosition?.x, 0)
  const y = finite(petPosition?.y, 0)
  const centerX = x + petSize / 2
  const horizontalRoom = Math.min(centerX - VIEWPORT_MARGIN, area.width - centerX - VIEWPORT_MARGIN)
  const maxWidth = Math.round(Math.min(260, Math.max(120, horizontalRoom * 2)))
  return {
    maxWidth,
    placement: y < 96 ? 'bottom' : 'top',
  }
}
