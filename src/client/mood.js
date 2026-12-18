/**
 * Session-aware mood for the pet.
 *
 * The pet observes the running DSH session and reports one coarse mood. The
 * subscription is optional: compositions without the Session services keep
 * the pet idle and interactive instead of failing to load.
 */

export const MOODS = Object.freeze({
  IDLE: 'idle',
  WORKING: 'working',
  ATTENTION: 'attention',
  DONE: 'done',
  ERROR: 'error',
})

function createObservable(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set(next) {
      if (Object.is(value, next)) return
      value = next
      for (const listener of [...listeners]) {
        try {
          listener()
        } catch (error) {
          // One faulty consumer must not stop other subscribers.
          globalThis.console?.error?.('[live2d-mate] mood subscriber failed', error)
        }
      }
    },
  }
}

const IDLE_SNAPSHOT = Object.freeze({ mood: MOODS.IDLE, sessionId: null })

/**
 * Derive a coarse mood from the Session catalog and status table.
 * @param {{ids?: string[], byId?: Record<string, any>}} list - Session list snapshot.
 * @param {Map<string, any>} status - Session status by id.
 * @returns {{mood: string, sessionId: string | null}} Derived pet mood.
 */
export function deriveMood(list, status) {
  const ids = Array.isArray(list?.ids) ? list.ids : []
  const rows = list?.byId ?? {}
  const statuses = status instanceof Map ? status : new Map()
  const mainView = ids.find(id => (rows[id]?.retainedBy?.mainView ?? 0) > 0)

  const moodOf = (entry) => {
    if (entry === undefined) return MOODS.IDLE
    if (entry.pendingInteraction) return MOODS.ATTENTION
    if (entry.running === true) return MOODS.WORKING
    if (entry.completionFailed) return MOODS.ERROR
    if (entry.completionUnread) return MOODS.DONE
    return MOODS.IDLE
  }

  // The open, main-view Session owns the pet's mood. Background Sessions run
  // on their own and must not make the pet react while the user is focused on
  // another conversation.
  if (mainView !== undefined) {
    return { mood: moodOf(statuses.get(mainView)), sessionId: mainView }
  }

  for (const id of ids) {
    const mood = moodOf(statuses.get(id))
    if (mood !== MOODS.IDLE) return { mood, sessionId: id }
  }

  // No Session is retained by the main view yet (for example while a panel is
  // open); still surface the first known status fact.
  for (const [id, entry] of statuses) {
    const mood = moodOf(entry)
    if (mood !== MOODS.IDLE) return { mood, sessionId: id }
  }

  return { mood: MOODS.IDLE, sessionId: ids[0] ?? null }
}

/**
 * Create the observable mood source and bind it to the Session services when
 * they exist.
 * @param {any} ctx - Client Cordis context.
 * @returns {{getSnapshot: () => {mood: string, sessionId: string | null}, subscribe: (listener: () => void) => () => void}} Mood source.
 */
export function createMoodSource(ctx) {
  const source = createObservable(IDLE_SNAPSHOT)
  const inject = typeof ctx?.inject === 'function' ? ctx.inject.bind(ctx) : undefined
  if (inject === undefined) return source

  inject(['sessions', 'uiSession', 'uiSession.sessionStatus'], (scope) => {
    const sessions = scope.sessions
    // `uiSession` owns the nested service; read it through the injected face
    // and fall back to the dotted service name for older client runtimes.
    const status = scope.uiSession?.sessionStatus ?? scope.get?.('uiSession.sessionStatus')
    if (sessions?.list === undefined || status === undefined) return
    const update = () => {
      const next = deriveMood(sessions.list.getSnapshot(), status.getSnapshot())
      const current = source.getSnapshot()
      if (next.mood !== current.mood || next.sessionId !== current.sessionId) {
        source.set(Object.freeze(next))
      }
    }
    const offList = sessions.list.subscribe(update)
    const offStatus = status.subscribe(update)
    update()
    scope.effect(() => () => {
      offList()
      offStatus()
    }, 'live2d-mate: session mood subscriptions')
  })

  return source
}
