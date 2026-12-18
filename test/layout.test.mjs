import test from 'node:test'
import assert from 'node:assert/strict'
import { PANEL_WIDTH, computeBubbleLayout, computePanelLayout } from '../src/client/panel-layout.js'

const rect = (layout) => ({
  left: Number(layout.panelStyle.left),
  right: Number(layout.panelStyle.left) + Number(layout.panelStyle.width),
  top: layout.panelStyle.top === 'auto' ? null : Number(layout.panelStyle.top),
  bottom: Number(layout.panelStyle.bottom),
})

function overlaps(panel, pet, size) {
  const panelRight = panel.left + panel.width
  const panelBottom = panel.top === null ? Number.POSITIVE_INFINITY : panel.top + Number(panel.maxHeight)
  const panelTop = panel.top === null ? 0 : panel.top
  return pet.x < panelRight && pet.x + size > panel.left && pet.y < panelBottom && pet.y + size > panelTop
}

test('desktop panel sits left of the default bottom-right pet without overlap', () => {
  const viewport = { width: 1280, height: 800 }
  const size = 240
  const pet = { x: viewport.width - size - 24, y: viewport.height - size - 88 }
  const layout = computePanelLayout(viewport, size, pet)
  const panel = rect(layout)
  assert.equal(panel.right, pet.x - 16)
  assert.equal(panel.bottom, 12)
  assert.equal(layout.petPreviewPos.x, pet.x)
  assert.equal(layout.petPreviewPos.y, pet.y)
  assert.equal(overlaps(layout.panelStyle, layout.petPreviewPos, size), false)
})

test('desktop panel moves to the right when the pet lives on the left', () => {
  const viewport = { width: 1280, height: 800 }
  const size = 240
  const pet = { x: 24, y: 500 }
  const layout = computePanelLayout(viewport, size, pet)
  const panel = rect(layout)
  assert.equal(panel.left, pet.x + size + 16)
  assert.equal(layout.petPreviewPos.x, pet.x)
  assert.equal(overlaps(layout.panelStyle, layout.petPreviewPos, size), false)
})

test('desktop panel shifts the preview pet when the preferred side is clamped', () => {
  const viewport = { width: 900, height: 800 }
  const size = 240
  const pet = { x: 330, y: 400 }
  const layout = computePanelLayout(viewport, size, pet)
  const panel = rect(layout)
  assert.equal(panel.left, 12)
  assert.equal(layout.petPreviewPos.x, panel.right + 16)
  assert.equal(overlaps(layout.panelStyle, layout.petPreviewPos, size), false)
})

test('narrow screens dock the panel to the top and keep the pet below it', () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 640 }, { width: 390, height: 500 }]) {
    const size = 240
    const pet = { x: viewport.width - size - 24, y: Math.max(8, viewport.height - size - 88) }
    const layout = computePanelLayout(viewport, size, pet)
    assert.equal(layout.panelStyle.top, 12)
    assert.equal(layout.panelStyle.left, 12)
    assert.equal(layout.panelStyle.right, 12)
    assert.ok(layout.panelStyle.maxHeight >= 200)
    assert.ok(layout.petPreviewPos.y >= 12 + layout.panelStyle.maxHeight + 16)
    assert.ok(layout.petPreviewPos.y + size <= Math.max(8, viewport.height - 8) + 1e-6)
    assert.equal(overlaps(layout.panelStyle, layout.petPreviewPos, size), false)
  }
})

test('panel layout survives missing or non-finite inputs', () => {
  const layout = computePanelLayout({ width: NaN, height: undefined }, NaN, { x: 'bad', y: Infinity })
  assert.ok(Number.isFinite(layout.panelStyle.left))
  assert.ok(Number.isFinite(layout.panelStyle.width))
  assert.ok(Number.isFinite(layout.petPreviewPos.x))
  assert.ok(Number.isFinite(layout.petPreviewPos.y))
  assert.equal(layout.panelStyle.width, PANEL_WIDTH)
})

test('bubble stays inside the horizontal viewport and flips below near the top', () => {
  const viewport = { width: 1280, height: 800 }
  const defaultBubble = computeBubbleLayout(viewport, 240, { x: viewport.width - 264, y: 472 })
  assert.equal(defaultBubble.placement, 'top')
  assert.ok(defaultBubble.maxWidth <= 260)
  assert.ok(viewport.width - (viewport.width - 264 + 120) >= defaultBubble.maxWidth / 2)

  const edgeBubble = computeBubbleLayout(viewport, 240, { x: 8, y: 8 })
  assert.equal(edgeBubble.placement, 'bottom')
  assert.ok(edgeBubble.maxWidth >= 120 && edgeBubble.maxWidth <= 260)
  assert.ok(8 + 120 - edgeBubble.maxWidth / 2 >= 0)

  const smallBubble = computeBubbleLayout({ width: 390, height: 844 }, 140, { x: 390 - 140 - 24, y: 600 })
  assert.ok(smallBubble.maxWidth <= 260)
  assert.ok(390 - (390 - 140 - 24 + 70) >= smallBubble.maxWidth / 2 - 1)
})
