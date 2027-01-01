import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PETS, DEFAULT_PET } from '../../src/pets.js'
import { LOCALES } from '../../src/i18n.js'

const manifest = JSON.parse(readFileSync(new URL('../../orca-plugin.json', import.meta.url), 'utf8'))

for (const [key, choices, defaultValue] of [
  ['pet', Object.keys(PETS), DEFAULT_PET],
  ['language', ['auto', ...LOCALES], 'auto']
]) {
  test(`manifest ${key} choices, labels and default match the plugin`, () => {
    const setting = manifest.contributes.settings.find(s => s.key === key)
    assert.ok(setting)
    assert.deepEqual(setting.enum, choices)
    assert.equal(setting.default, defaultValue)
    assert.ok(Array.isArray(setting.enumLabels))
    assert.equal(setting.enumLabels.length, choices.length)
  })
}
