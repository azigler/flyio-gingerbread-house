import { readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const pattern = /^bakery-\d{13}-[a-f0-9]+\.sqlite$/

function copy(source: string, path: string) {
  using live = new DatabaseSync(source, { readOnly: true })
  live.prepare('VACUUM INTO ?').run(path)
  using saved = new DatabaseSync(path, { readOnly: true })
  if (saved.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('Bad backup')
  saved.prepare('SELECT 1 FROM houses LIMIT 1').get()
}

function backup(dir: string, name: string, first: boolean) {
  if (!pattern.test(name)) throw Error('Bad backup name')
  const source = join(dir, 'bakery.sqlite')
  if (first && !statSync(source, { throwIfNoEntry: false })) return 'first install'
  const path = join(dir, name)
  const temp = path + '.partial'
  try {
    copy(source, temp)
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
    rmSync(temp + '-journal', { force: true })
  }
  const copies = readdirSync(dir).filter(file => pattern.test(file)).sort()
  for (const file of copies.slice(0, -5)) rmSync(join(dir, file))
  return 'verified'
}

if (import.meta.main) {
  const [, , dir, name, mode] = process.argv
  if (!dir || !name) throw Error('Expected a data directory and backup name')
  console.log(backup(dir, name, mode === 'first'))
}
