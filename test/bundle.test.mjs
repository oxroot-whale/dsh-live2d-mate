import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// The built bundle is a browser script; give it the few globals evaluated at
// module load. Rendering a model needs WebGL and stays covered by the engine
// tests, not here.
globalThis.window = globalThis
globalThis.document = { currentScript: null }

test('built bundle registers and exports the plugin and its overlay', async () => {
  let registration
  globalThis.__ModuleLoader__ = {
    load(definition) { registration = definition },
  }
  await import(pathToFileURL(join(ROOT, 'lib', 'client.js')).href)
  assert.ok(registration, 'bundle did not call window.__ModuleLoader__.load')
  assert.equal(registration.id, 'dsh-live2d-mate')
  assert.equal(typeof registration.factory, 'function')

  const reactStub = {}
  const plugin = registration.factory((specifier) => {
    if (specifier === 'react') return reactStub
    throw new Error(`unexpected external require: ${specifier}`)
  })
  assert.equal(typeof plugin.apply, 'function')
  assert.deepEqual(plugin.inject, ['slots', 'locale'])

  const localeRegistrations = []
  const slotRegistrations = []
  const optionalInjects = []
  const cleanups = []
  const fakeCtx = {
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return () => {}
    },
    locale: {
      register(namespace, dictionaries) {
        localeRegistrations.push({ namespace, dictionaries })
        return () => {}
      },
    },
    slots: {
      inject(key, callback) {
        assert.equal(key, 'shell.overlay')
        callback()
        return () => {}
      },
      register(options, component) {
        slotRegistrations.push({ options, component })
        return () => {}
      },
    },
    inject(dependencies, callback) {
      // No Session services in this fixture; the real page provides them.
      optionalInjects.push(dependencies)
      void callback
    },
  }

  plugin.apply(fakeCtx)

  assert.equal(localeRegistrations.length, 1)
  assert.equal(localeRegistrations[0].namespace, 'live2dMate')
  assert.deepEqual(Object.keys(localeRegistrations[0].dictionaries).sort(), ['en', 'zh'])
  assert.ok(localeRegistrations[0].dictionaries.en.title)
  assert.ok(localeRegistrations[0].dictionaries.zh.title)

  assert.equal(slotRegistrations.length, 1)
  const { options, component } = slotRegistrations[0]
  assert.equal(options.name, 'shell.overlay')
  assert.equal(options.id, 'live2d-mate.pet')
  assert.equal(options.order, 100)
  assert.equal(options.locale, 'live2dMate')
  assert.equal(typeof component, 'function')

  const injected = options.inject()
  assert.ok(injected.hooks.mood, 'overlay entry should inject the mood hook')
  assert.deepEqual(injected.hooks.mood.getSnapshot(), { mood: 'idle', sessionId: null })
  assert.equal(typeof injected.hooks.mood.subscribe, 'function')
  const unsubscribe = injected.hooks.mood.subscribe(() => {})
  assert.equal(typeof unsubscribe, 'function')
  unsubscribe()

  assert.deepEqual(optionalInjects, [['sessions', 'uiSession', 'uiSession.sessionStatus']])
  for (const cleanup of cleanups) cleanup()
})
