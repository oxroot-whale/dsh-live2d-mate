/**
 * Browser entry of the Live2D Mate bundle.
 *
 * The plugin contributes one frame-wide pet overlay and registers its own
 * bilingual copy with the host locale service.
 */
import { PetOverlay } from './PetOverlay.jsx'
import { createMoodSource } from './mood.js'
import { NS, dictionaries } from './locales.js'

/** Services required before the overlay can register. */
export const inject = ['slots', 'locale']

/**
 * Register dictionaries, session-mood observation, and the pet overlay.
 * @param {any} ctx - Client plugin context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, dictionaries), 'live2d-mate: dictionaries')

  const mood = createMoodSource(ctx)

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'live2d-mate.pet',
    order: 100,
    locale: NS,
    inject: () => ({ hooks: { mood } }),
  }, PetOverlay))
}
