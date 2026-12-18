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

/** Modifier keys, in the order a combination is written. */
export const MODIFIER_KEYS = [
  'leftctrl',
  'leftshift',
  'leftalt',
  'leftsuper',
  'rightctrl',
  'rightshift',
  'rightalt',
  'rightsuper',
] as const

export function isModifierKey(id: string): boolean {
  return (MODIFIER_KEYS as readonly string[]).includes(id)
}

/** `leftctrl+leftshift+f12` → its keys. A key id may itself end in `+` (`keypad+`). */
export function splitCombo(action: string): string[] {
  const parts: string[] = []
  for (const part of action.trim().toLowerCase().split('+')) {
    const last = parts.length - 1
    if (part === '' && last >= 0) parts[last] += '+'
    else parts.push(part.trim())
  }
  return parts
}

export function isCombo(action: string): boolean {
  return splitCombo(action).length > 1
}

/** One action out of several keys: no repeats, modifiers first. */
export function joinCombo(keys: readonly string[]): string {
  const unique = [...new Set(keys)]
  return [
    ...MODIFIER_KEYS.filter((key) => unique.includes(key)),
    ...unique.filter((key) => !isModifierKey(key)),
  ].join('+')
}

/** `button8` → `B8`, the short name rivalcfg's own numbering gives a button. */
export function buttonTag(id: string): string {
  const number = id.match(/^button(\d+)$/)
  if (number) return `B${number[1]}`
  if (id === 'scrollup') return 'S↑'
  if (id === 'scrolldown') return 'S↓'
  return id
}

/** What a key-capture session has seen so far. */
export interface Capture {
  /** Keys that are down right now. */
  held: readonly string[]
  /** Modifiers pressed since the session started, in the order they came. */
  modifiers: readonly string[]
}

export const EMPTY_CAPTURE: Capture = { held: [], modifiers: [] }

/**
 * One key event of a capture session. Returns the new state, and `commit` once the
 * binding is complete:
 * - a non-modifier key completes it at once, together with the modifiers held;
 * - releasing everything with only modifiers pressed completes it as those modifiers;
 * - a mouse that sends one key per button (`maxKeys` 1) completes on the first key.
 */
export function captureStep(
  state: Capture,
  event: { type: 'down' | 'up'; key: string },
  maxKeys: number,
): { state: Capture; commit?: string } {
  if (event.type === 'down') {
    if (maxKeys < 2) return { state: EMPTY_CAPTURE, commit: event.key }
    if (!isModifierKey(event.key)) {
      const modifiers = state.modifiers.slice(0, maxKeys - 1)
      return { state: EMPTY_CAPTURE, commit: joinCombo([...modifiers, event.key]) }
    }
    return {
      state: {
        held: [...new Set([...state.held, event.key])],
        modifiers: [...new Set([...state.modifiers, event.key])],
      },
    }
  }
  const held = state.held.filter((key) => key !== event.key)
  if (held.length === 0 && state.modifiers.length > 0) {
    return { state: EMPTY_CAPTURE, commit: joinCombo(state.modifiers.slice(0, maxKeys)) }
  }
  return { state: { held, modifiers: state.modifiers } }
}
