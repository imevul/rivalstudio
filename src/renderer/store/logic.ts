/** Pure rules behind the editor: what changed, what is safe, where things go. */
import type {
  ButtonsValue,
  Setting,
  SettingKind,
  SettingValue,
  SettingValues,
} from '../../shared/protocol'

export function sameValue(a: SettingValue | undefined, b: SettingValue | undefined): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined || a === null || b === null) return false
  if (typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, index) => sameValue(item as SettingValue, b[index] as SettingValue))
  }
  const left = a as Record<string, SettingValue>
  const right = b as Record<string, SettingValue>
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every((key) => sameValue(left[key], right[key]))
}

/** The entries of `next` that differ from `base`. */
export function diff(next: SettingValues, base: SettingValues): SettingValues {
  const changed: SettingValues = {}
  for (const [name, value] of Object.entries(next)) {
    if (!sameValue(value, base[name])) changed[name] = value
  }
  return changed
}

export const isEmpty = (values: SettingValues) => Object.keys(values).length === 0

/**
 * Kinds that are pushed to the mouse while you edit. Button maps are left out
 * on purpose: a half-finished map should never reach the mouse by itself.
 */
const LIVE_KINDS: ReadonlySet<SettingKind> = new Set([
  'choice',
  'range',
  'dpi',
  'dpi_xy',
  'color',
  'reactive_color',
  'gradient',
])

export function liveSubset(values: SettingValues, settings: readonly Setting[]): SettingValues {
  const live: SettingValues = {}
  for (const setting of settings) {
    const value = values[setting.name]
    if (value !== undefined && LIVE_KINDS.has(setting.kind)) live[setting.name] = value
  }
  return live
}

/** Whether some button still produces a left click. Without one, the mouse is hard to use. */
export function hasLeftClick(value: ButtonsValue): boolean {
  return Object.values(value.map).includes('button1')
}

export function leftClickLost(values: SettingValues, settings: readonly Setting[]): boolean {
  return settings.some((setting) => {
    if (setting.kind !== 'buttons') return false
    const value = values[setting.name] as ButtonsValue | undefined
    return value !== undefined && !hasLeftClick(value)
  })
}

export type TabId = 'buttons' | 'lighting' | 'sensitivity' | 'power' | 'advanced'

export const TAB_LABELS: Record<TabId, string> = {
  buttons: 'Buttons',
  lighting: 'Lighting',
  sensitivity: 'Sensitivity',
  power: 'Power',
  advanced: 'Advanced',
}

/** Which inspector tab a setting belongs to. Anything unclaimed lands in Advanced. */
export function tabOf(setting: Setting): TabId {
  const name = setting.name
  if (setting.kind === 'buttons') return 'buttons'
  if (/timer|sleep|dim|power|battery/.test(name)) return 'power'
  if (
    setting.kind === 'color' ||
    setting.kind === 'reactive_color' ||
    setting.kind === 'gradient'
  ) {
    return 'lighting'
  }
  if (/color|light|led|rainbow|brightness|illumination|effect/.test(name)) return 'lighting'
  if (setting.kind === 'dpi' || setting.kind === 'dpi_xy') return 'sensitivity'
  if (/sensitivity|polling|dpi|cpi/.test(name)) return 'sensitivity'
  return 'advanced'
}

export function groupByTab(settings: readonly Setting[]): Map<TabId, Setting[]> {
  const order: TabId[] = ['buttons', 'lighting', 'sensitivity', 'power', 'advanced']
  const groups = new Map<TabId, Setting[]>()
  for (const tab of order) {
    const members = settings.filter((setting) => tabOf(setting) === tab)
    if (members.length > 0) groups.set(tab, members)
  }
  return groups
}

/** Rounds to the nearest value the device accepts. */
export function snap(
  value: number,
  limits: { min: number; max: number; step: number; allowed?: number[] | undefined },
): number {
  if (!Number.isFinite(value)) return limits.min
  if (limits.allowed && limits.allowed.length > 0) {
    return limits.allowed.reduce((best, candidate) =>
      Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best,
    )
  }
  const step = limits.step > 0 ? limits.step : 1
  const snapped = limits.min + Math.round((value - limits.min) / step) * step
  return Math.min(limits.max, Math.max(limits.min, snapped))
}

const LIGHTING_KINDS: ReadonlySet<SettingKind> = new Set(['color', 'reactive_color', 'gradient'])

/** The lighting part of some values: what a mouse without colour memory needs sent again. */
export function pickLighting(values: SettingValues, settings: readonly Setting[]): SettingValues {
  const picked: SettingValues = {}
  for (const setting of settings) {
    const value = values[setting.name]
    if (value !== undefined && LIGHTING_KINDS.has(setting.kind)) picked[setting.name] = value
  }
  return picked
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
