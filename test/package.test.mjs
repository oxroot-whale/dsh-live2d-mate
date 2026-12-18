import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

async function readJson(relativePath) {
  return JSON.parse(await readFile(join(ROOT, relativePath), 'utf8'))
}

async function readText(relativePath) {
  return readFile(join(ROOT, relativePath), 'utf8')
}

async function exists(relativePath) {
  try {
    return (await stat(join(ROOT, relativePath))).isFile()
  } catch {
    return false
  }
}

test('manifest is an installable DSH bundle with a web client', async () => {
  const pkg = await readJson('package.json')
  assert.equal(pkg.name, 'dsh-live2d-mate')
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.exports['.'], './index.js')
  assert.equal(pkg.exports['./client'], './lib/client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, false)
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4')
  for (const required of [
    'index.js',
    'lib/client.js',
    'cordis.patch.yml',
    'locale/en.json',
    'locale/zh.json',
    'docs/DETAIL.md',
    'docs/DETAIL.zh.md',
    'docs/preview.svg',
    'icon.svg',
    'LICENSE',
    'README.md',
    'README.zh.md',
    'THIRD_PARTY_NOTICES.md',
  ]) {
    assert.ok(await exists(required), `missing packaged file ${required}`)
  }
})

test('patch inserts one Live2D Mate row and the host entry exports apply', async () => {
  const patch = await readText('cordis.patch.yml')
  assert.match(patch, /- insert:/)
  assert.match(patch, /id:\s*live2d-mate/)
  assert.match(patch, /name:\s*dsh-live2d-mate/)
  const host = await readText('index.js')
  assert.match(host, /export function apply\(\)\s*\{\s*\}/)
})

test('built client bundle is a valid lazy loader registration', async () => {
  const bundle = await readText('lib/client.js')
  assert.ok(bundle.startsWith('window.__ModuleLoader__.load({'), 'bundle must start with the module loader registration')
  assert.match(bundle, /id:\s*"dsh-live2d-mate"/)
  assert.match(bundle, /factory\(require\)/)
  assert.ok(bundle.includes('Live2D Cubism Core'), 'bundle should retain third-party license banner')
  assert.ok(!bundle.includes('http://localhost'), 'bundle should not reference local dev servers')
  assert.ok(!/\bimport\s+['"]https?:/.test(bundle), 'bundle should not import external scripts')
})

test('localized metadata and detail documents are complete', async () => {
  const en = await readJson('locale/en.json')
  const zh = await readJson('locale/zh.json')
  for (const [locale, meta] of [['en', en.meta], ['zh', zh.meta]]) {
    assert.ok(meta.title.trim().length > 0, `${locale} title`)
    assert.ok(meta.description.trim().length > 0, `${locale} description`)
    assert.match(meta.detail, /^docs\/DETAIL(\.zh)?\.md$/)
    const document = (await readText(meta.detail)).trim()
    const lines = document.split(/\r?\n/).filter(line => line.trim() !== '')
    assert.equal(lines.length, 1, `${locale} detail document must contain exactly one image line`)
    assert.match(lines[0], /^!\[[^\]]+\]\(preview\.svg\)$/)
  }
  assert.equal(en.meta.detail, 'docs/DETAIL.md')
  assert.equal(zh.meta.detail, 'docs/DETAIL.zh.md')
  assert.match(en.meta.title, /^[A-Z]/, 'English title should use sentence case')
  assert.ok(await exists('docs/preview.svg'))
})

test('artwork is self-contained, correctly sized, and has no active content', async () => {
  const icon = await readText('icon.svg')
  assert.match(icon, /<svg[^>]*width="36"[^>]*height="36"/)
  assert.ok((await stat(join(ROOT, 'icon.svg'))).size <= 256 * 1024)
  for (const source of [icon, await readText('docs/preview.svg')]) {
    assert.match(source, /<svg/)
    assert.ok(!/<script\b/i.test(source), 'no scripts in artwork')
    assert.ok(!/<foreignObject\b/i.test(source), 'no foreignObject in artwork')
    assert.ok(!/\son[a-z]+\s*=/i.test(source), 'no event handlers in artwork')
    assert.ok(!/<style\b/i.test(source), 'no stylesheets in artwork')
    assert.ok(!/@import|https?:\/\/(?!www\.w3\.org)/i.test(source), 'no external resources in artwork')
  }
  const preview = await readText('docs/preview.svg')
  assert.match(preview, /<svg[^>]*width="640"[^>]*height="360"/)
  assert.ok(!/<text\b/i.test(preview), 'preview should be text-free')
})

test('license notices cover the bundled model and proprietary core', async () => {
  const license = await readText('LICENSE')
  assert.match(license, /^MIT License/)
  assert.match(license, /Copyright \(c\) 2026 oxroot-whale/)
  const notices = await readText('THIRD_PARTY_NOTICES.md')
  assert.match(notices, /Live2D Cubism Core/)
  assert.match(notices, /Live2D Proprietary Software License/)
  assert.match(notices, /Mark-kun/)
  assert.match(notices, /This content uses sample data owned and copyrighted by Live2D Inc\./)
  assert.match(notices, /pixi\.js/)
  assert.match(notices, /pixi-live2d-display/)
  assert.match(notices, /fflate/)
  const modelNotice = await readText('assets/models/mark/README.md')
  assert.match(modelNotice, /This content uses sample data owned and copyrighted by Live2D Inc\./)
  assert.ok(await exists('assets/models/mark/Mark.model3.json'))
  assert.ok(await exists('assets/models/mark/Mark.moc3'))
  assert.ok(await exists('vendor/live2dcubismcore.min.js'))
})
