import test from 'node:test'
import assert from 'node:assert/strict'
import { ERROR_KEYS, MOOD_KEYS, NS, TAP_KEYS, dictionaries, en, zh } from '../src/client/locales.js'

test('English and Chinese dictionaries share the same keys and placeholders', () => {
  assert.equal(NS, 'live2dMate')
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(en)) {
    const english = en[key]
    const chinese = zh[key]
    assert.equal(typeof english, 'string', `en.${key} should be a string`)
    assert.equal(typeof chinese, 'string', `zh.${key} should be a string`)
    assert.ok(english.trim().length > 0, `en.${key} should not be empty`)
    assert.ok(chinese.trim().length > 0, `zh.${key} should not be empty`)
    const enParams = [...english.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    const zhParams = [...chinese.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    assert.deepEqual(enParams, zhParams, `placeholders differ for ${key}`)
  }
  assert.deepEqual(dictionaries, { zh, en })
})

test('mapped keys point at existing dictionary entries', () => {
  for (const key of [...Object.values(ERROR_KEYS), ...Object.values(MOOD_KEYS), ...TAP_KEYS]) {
    assert.ok(key in en, `missing en key ${key}`)
    assert.ok(key in zh, `missing zh key ${key}`)
  }
})

test('no Chinese-only copy leaked into the English dictionary', () => {
  for (const [key, value] of Object.entries(en)) {
    assert.ok(!/[\u4e00-\u9fff]/.test(value), `en.${key} contains Chinese characters`)
  }
})
