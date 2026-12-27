import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { build } from 'vite'

test('each runtime package in the page has a licence', async () => {
  const result = await build({ logLevel: 'silent', build: { write: false } })
  assert.ok('output' in result)
  const packages = new Set<string>()
  for (const chunk of result.output) {
    if (chunk.type !== 'chunk') continue
    for (const id of Object.keys(chunk.modules)) {
      if (id.startsWith('\0vite/')) packages.add('vite') // Preload helpers
      const name = id.match(/.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]
      if (name) packages.add(name)
    }
  }
  assert.ok(packages.has('three'))
  for (const name of packages) {
    const source = name === 'vite'
      ? readFileSync('node_modules/vite/LICENSE.md', 'utf8').match(/MIT License\n[^]*?SOFTWARE\.\n/)?.[0]
      : readFileSync(`node_modules/${name}/LICENSE`, 'utf8')
    assert.equal(readFileSync(`web/public/licences/${name}-MIT.txt`, 'utf8'), source, name)
  }
})
