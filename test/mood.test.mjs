import test from 'node:test'
import assert from 'node:assert/strict'
import { MOODS, createMoodSource, deriveMood } from '../src/client/mood.js'

function listOf(rows) {
  const byId = {}
  const ids = []
  for (const row of rows) {
    ids.push(row.id)
    byId[row.id] = {
      id: row.id,
      running: row.running ?? false,
      retainedBy: { mainView: row.mainView ?? 0 },
    }
  }
  return { ids, byId }
}

function statusMap(entries) {
  return new Map(entries.map(([id, status]) => [id, {
    running: undefined,
    pendingInteraction: undefined,
    completionUnread: false,
    completionFailed: false,
    ...status,
  }]))
}

test('deriveMood prefers the main-view session and orders attention over running', () => {
  const list = listOf([
    { id: 'background', running: true },
    { id: 'main', mainView: 1, running: true },
  ])
  assert.deepEqual(
    deriveMood(list, statusMap([['background', { running: true }], ['main', { running: true }]])),
    { mood: MOODS.WORKING, sessionId: 'main' },
  )
  assert.deepEqual(
    deriveMood(list, statusMap([['main', { running: true, pendingInteraction: { kind: 'approval' } }]])),
    { mood: MOODS.ATTENTION, sessionId: 'main' },
  )
  assert.deepEqual(
    deriveMood(list, statusMap([['main', { completionUnread: true, completionFailed: true }]])),
    { mood: MOODS.ERROR, sessionId: 'main' },
  )
  assert.deepEqual(
    deriveMood(list, statusMap([['main', { completionUnread: true }]])),
    { mood: MOODS.DONE, sessionId: 'main' },
  )
  assert.deepEqual(
    deriveMood(listOf([{ id: 'main', mainView: 1 }]), statusMap([['main', {}]])),
    { mood: MOODS.IDLE, sessionId: 'main' },
  )
})

test('deriveMood scopes to the main-view session and ignores background sessions', () => {
  const list = listOf([{ id: 'main', mainView: 1 }, { id: 'other', running: true }])
  assert.deepEqual(
    deriveMood(list, statusMap([['main', {}], ['other', { running: true }]])),
    { mood: MOODS.IDLE, sessionId: 'main' },
  )
  assert.deepEqual(
    deriveMood(list, statusMap([['main', { running: true }], ['other', { completionUnread: true }]])),
    { mood: MOODS.WORKING, sessionId: 'main' },
  )
  // With no main view (for example while a management panel is open), any
  // known Session status fact is still useful.
  const noMain = listOf([{ id: 'background', running: true }])
  assert.deepEqual(deriveMood(noMain, statusMap([['background', { running: true }]])), {
    mood: MOODS.WORKING,
    sessionId: 'background',
  })
  assert.deepEqual(deriveMood({ ids: [], byId: {} }, new Map()), { mood: MOODS.IDLE, sessionId: null })
  assert.deepEqual(deriveMood(undefined, undefined), { mood: MOODS.IDLE, sessionId: null })
})

test('createMoodSource stays idle without Session services', () => {
  const source = createMoodSource({})
  assert.deepEqual(source.getSnapshot(), { mood: MOODS.IDLE, sessionId: null })
  const listener = () => {}
  const off = source.subscribe(listener)
  off()
})

test('createMoodSource subscribes and publishes only changed moods', () => {
  let listSnapshot = listOf([{ id: 's1', mainView: 1 }])
  let statusSnapshot = statusMap([['s1', {}]])
  const listListeners = new Set()
  const statusListeners = new Set()
  let effectCleanup
  const scope = {
    sessions: {
      list: {
        getSnapshot: () => listSnapshot,
        subscribe: (listener) => {
          listListeners.add(listener)
          return () => listListeners.delete(listener)
        },
      },
    },
    uiSession: {
      sessionStatus: {
        getSnapshot: () => statusSnapshot,
        subscribe: (listener) => {
          statusListeners.add(listener)
          return () => statusListeners.delete(listener)
        },
      },
    },
    effect: (callback) => {
      effectCleanup = callback()
    },
  }
  const ctx = {
    inject: (deps, callback) => {
      assert.deepEqual(deps, ['sessions', 'uiSession', 'uiSession.sessionStatus'])
      callback(scope)
    },
  }
  const source = createMoodSource(ctx)
  const seen = []
  const unsubscribe = source.subscribe(() => { seen.push(source.getSnapshot().mood) })
  assert.equal(source.getSnapshot().mood, MOODS.IDLE)

  statusSnapshot = statusMap([['s1', { running: true }]])
  for (const listener of [...statusListeners]) listener()
  assert.equal(source.getSnapshot().mood, MOODS.WORKING)

  // Re-publishing the same mood must not notify consumers.
  statusSnapshot = statusMap([['s1', { running: true, completionUnread: false }]])
  for (const listener of [...statusListeners]) listener()
  assert.deepEqual(seen, [MOODS.WORKING])

  listSnapshot = listOf([{ id: 's1', mainView: 1 }, { id: 's2', running: true }])
  statusSnapshot = statusMap([['s1', { completionUnread: true }], ['s2', { running: true }]])
  for (const listener of [...statusListeners]) listener()
  assert.equal(source.getSnapshot().mood, MOODS.DONE)
  assert.deepEqual(seen, [MOODS.WORKING, MOODS.DONE])

  // A background Session running while the main view is idle stays quiet.
  statusSnapshot = statusMap([['s1', {}], ['s2', { running: true }]])
  for (const listener of [...statusListeners]) listener()
  assert.equal(source.getSnapshot().mood, MOODS.IDLE)
  assert.deepEqual(seen, [MOODS.WORKING, MOODS.DONE, MOODS.IDLE])

  unsubscribe()
  effectCleanup?.()
  assert.equal(listListeners.size, 0)
  assert.equal(statusListeners.size, 0)
})
