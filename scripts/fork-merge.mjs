// Estúdio DJ José Silva: resolves the merge conflicts that every update from the original AI Music Studio brings
// in the same few files, so the name, the logo, the update address and the added functions stay.
// Run by .github/workflows/fork-update.yml after `git merge --no-commit upstream/main` stopped with conflicts.
// Exit code 0: every conflict was resolved (and staged). 1: a conflict needs a person (the workflow opens an issue).
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const sh = (cmd) => execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const side = (n, path) => { try { return sh(`git show :${n}:"${path}"`) } catch { return null } }   // 2 = ours, 3 = theirs
const conflicted = sh('git diff --name-only --diff-filter=U').split('\n').map((s) => s.trim()).filter(Boolean)
const left = []

for (const path of conflicted) {
  const ours = side(2, path), theirs = side(3, path)
  let merged = null
  if (ours !== null && theirs !== null) {
    if (path === 'apps/desktop/package.json') merged = mergePackage(ours, theirs)
    else if (/^apps\/desktop\/src\/renderer\/src\/i18n\/(ui|locales)\/[a-z]+\.json$/.test(path)) merged = mergeJsonKeys(ours, theirs)
    else if (path === 'CHANGELOG.md') merged = mergeChangelog(ours, theirs)
    else if (path === 'pnpm-lock.yaml') merged = theirs          // rebuilt below from the merged package.json
  }
  if (merged === null) { left.push(path); continue }
  writeFileSync(path, merged)
  sh(`git add "${path}"`)
  console.log(`resolved: ${path}`)
}

if (conflicted.includes('pnpm-lock.yaml') || conflicted.includes('apps/desktop/package.json')) {
  sh('npx -y pnpm@9 install --lockfile-only --ignore-scripts')
  sh('git add pnpm-lock.yaml')
  console.log('pnpm-lock.yaml rebuilt')
}

if (left.length) {
  console.log(`needs a person: ${left.join(', ')}`)
  writeFileSync(process.env.RUNNER_TEMP ? `${process.env.RUNNER_TEMP}/conflicts.txt` : 'conflicts.txt', left.join('\n'))
  process.exit(1)
}

// the original's package.json, with this version's identity and added dependencies kept
function mergePackage(oursText, theirsText) {
  const o = JSON.parse(oursText), t = JSON.parse(theirsText)
  const out = { ...t }
  for (const k of ['dependencies', 'devDependencies']) out[k] = { ...(o[k] ?? {}), ...(t[k] ?? {}) }
  out.build = { ...t.build }
  if (o.build?.publish) out.build.publish = o.build.publish                    // updates come from this fork
  if (o.build?.nsis?.shortcutName) out.build.nsis = { ...t.build?.nsis, shortcutName: o.build.nsis.shortcutName }
  for (const k of ['productName', 'executableName', 'copyright']) if (o.build?.[k]) out.build[k] = o.build[k]   // this app's name in Windows
  if (o.build?.win?.artifactName) out.build.win = { ...t.build?.win, artifactName: o.build.win.artifactName }
  return JSON.stringify(out, null, 2) + '\n'
}

// translations: every key of both; for a key both changed, this version's text (Portuguese of Portugal) wins
function mergeJsonKeys(oursText, theirsText) {
  const o = JSON.parse(oursText), t = JSON.parse(theirsText)
  return JSON.stringify({ ...t, ...o }, null, 1) + '\n'
}

// the original's changelog with this version's own release sections (patch 100 and above) on top
function mergeChangelog(oursText, theirsText) {
  const split = (text) => {
    const i = text.indexOf('\n## ')
    if (i < 0) return { head: text, sections: [] }
    const head = text.slice(0, i + 1)
    const sections = text.slice(i + 1).split(/\n(?=## )/)
    return { head, sections }
  }
  const own = split(oursText).sections.filter((s) => /^## \d+\.\d+\.(\d{3,})/.test(s))
  const t = split(theirsText)
  const theirsSet = new Set(t.sections.map((s) => s.split('\n')[0]))
  const keep = own.filter((s) => !theirsSet.has(s.split('\n')[0]))
  return t.head + [...keep, ...t.sections].map((s) => s.replace(/\n*$/, '\n')).join('\n')
}
