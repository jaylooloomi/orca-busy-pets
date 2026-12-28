// tools/compare-with-orca.mjs loads src/reader.js and src/counts.js itself. This runs it on its synthetic fixture (no Orca call).
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { assert, test } from 'orca/testing'

test('the compare tool loads the plugin logic and agrees with its synthetic fixture', () => {
  const file = (path: string) => fileURLToPath(new URL(`../tools/${path}`, import.meta.url))
  const run = spawnSync(
    process.execPath,
    [file('compare-with-orca.mjs'), '--input', file('fixtures/worktree-ps.synthetic.json')],
    { encoding: 'utf8', timeout: 20_000 }
  )
  assert.equal(run.status, 0, run.stderr?.slice(-600))
  const [first, last] = run.stdout.trim().split('\n')
  const { plugin, orca, agree } = JSON.parse(first)
  assert.deepEqual([plugin.status, plugin.working, plugin.waiting, plugin.done], ['ok', 1, 1, 0])
  assert.equal(orca.remoteExcluded, 1)
  assert.equal(agree, true)
  assert.equal(last, 'agree on working, waiting and just finished (all non-bot) in 1/1 runs')
})
