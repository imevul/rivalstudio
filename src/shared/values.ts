/** Rules about setting values that both the core and the page need. */
import type { ButtonsValue, Setting, SettingValues } from './protocol'

export function hasLeftClick(value: ButtonsValue): boolean {
  return Object.values(value.map).includes('button1')
}

/** True when these values hold a button map in which nothing acts as the left click. */
export function leftClickLost(values: SettingValues, settings: readonly Setting[]): boolean {
  return settings.some((setting) => {
    if (setting.kind !== 'buttons') return false
    const value = values[setting.name] as ButtonsValue | undefined
    return value !== undefined && !hasLeftClick(value)
  })
}

/** What a profile holds: a value for each setting this mouse has, and nothing else. */
export function profileValues(values: SettingValues, settings: readonly Setting[]): SettingValues {
  const kept: SettingValues = {}
  for (const setting of settings) {
    const value = values[setting.name]
    if (value !== undefined && setting.kind !== 'action') kept[setting.name] = value
  }
  return kept
}

/**
 * Every light zone set to one colour: plain zones get the colour, animated
 * zones get it as a solid. The colour shown on click and everything else stay.
 */
export function accentValues(color: string, settings: readonly Setting[]): SettingValues {
  const values: SettingValues = {}
  for (const setting of settings) {
    if (setting.kind === 'color') values[setting.name] = color
    if (setting.kind === 'gradient') values[setting.name] = { kind: 'solid', color }
  }
  return values
}
