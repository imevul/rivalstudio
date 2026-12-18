import { describe, expect, it } from 'vitest'
import type { Setting } from '../../shared/protocol'
import { diff, groupByTab, hasLeftClick, leftClickLost, liveSubset, sameValue, snap } from './logic'

const meta = { label: '', description: '', cli: [], valueType: '' }
const settings: Setting[] = [
  {
    ...meta,
    name: 'sensitivity',
    kind: 'dpi',
    maxPresets: 5,
    min: 100,
    max: 18000,
    step: 100,
    default: [800],
  },
  {
    ...meta,
    name: 'polling_rate',
    kind: 'choice',
    options: ['125', '1000'],
    numeric: true,
    default: '1000',
  },
  { ...meta, name: 'z2_color', kind: 'color', default: '#ff0000' },
  {
    ...meta,
    name: 'led_brightness',
    kind: 'choice',
    options: ['0', '100'],
    numeric: true,
    default: '100',
  },
  { ...meta, name: 'sleep_timer', kind: 'range', min: 0, max: 20, step: 1, default: 5 },
  {
    ...meta,
    name: 'buttons_mapping',
    kind: 'buttons',
    buttons: [],
    special: [],
    layouts: ['qwerty'],
    multimedia: true,
    maxKeys: 1,
    default: { layout: 'qwerty', map: {} },
  },
  { ...meta, name: 'rainbow_effect', kind: 'action' },
  { ...meta, name: 'mystery', kind: 'raw' },
]

describe('sameValue / diff', () => {
  it('compares structurally', () => {
    expect(sameValue([800, 1600], [800, 1600])).toBe(true)
    expect(sameValue([800, 1600], [1600, 800])).toBe(false)
    expect(
      sameValue({ layout: 'qwerty', map: { a: 'b' } }, { layout: 'qwerty', map: { a: 'b' } }),
    ).toBe(true)
    expect(sameValue(null, '#ffffff')).toBe(false)
    expect(sameValue([{ x: 1, y: 2 }], [{ x: 1, y: 2 }])).toBe(true)
  })
  it('returns only what changed', () => {
    const base = { a: '1', b: [1, 2], c: '#000000' }
    expect(diff({ a: '1', b: [1, 3], c: '#000000' }, base)).toEqual({ b: [1, 3] })
    expect(diff(base, base)).toEqual({})
  })
})

describe('live preview', () => {
  it('never includes button maps or unknown kinds', () => {
    const live = liveSubset(
      { z2_color: '#00ff00', buttons_mapping: { layout: 'qwerty', map: {} }, mystery: 'x' },
      settings,
    )
    expect(live).toEqual({ z2_color: '#00ff00' })
  })
})

describe('left click guard', () => {
  it('notices a map with no left click', () => {
    expect(hasLeftClick({ layout: 'qwerty', map: { button1: 'a', button2: 'button2' } })).toBe(
      false,
    )
    expect(hasLeftClick({ layout: 'qwerty', map: { button1: 'a', button4: 'button1' } })).toBe(true)
    expect(
      leftClickLost(
        { buttons_mapping: { layout: 'qwerty', map: { button1: 'disabled' } } },
        settings,
      ),
    ).toBe(true)
    expect(leftClickLost({ z2_color: '#000000' }, settings)).toBe(false)
  })
})

describe('tabs', () => {
  it('sorts settings into tabs and keeps the rest in Advanced', () => {
    const groups = groupByTab(settings)
    const names = (tab: Parameters<typeof groups.get>[0]) => groups.get(tab)?.map((s) => s.name)
    expect(names('buttons')).toEqual(['buttons_mapping'])
    expect(names('lighting')).toEqual(['z2_color', 'led_brightness', 'rainbow_effect'])
    expect(names('sensitivity')).toEqual(['sensitivity', 'polling_rate'])
    expect(names('power')).toEqual(['sleep_timer'])
    expect(names('advanced')).toEqual(['mystery'])
  })
})

describe('snap', () => {
  it('uses the step or the allowed list', () => {
    expect(snap(849, { min: 100, max: 18000, step: 100 })).toBe(800)
    expect(snap(99999, { min: 100, max: 18000, step: 100 })).toBe(18000)
    expect(snap(700, { min: 0, max: 0, step: 0, allowed: [400, 800, 1600] })).toBe(800)
  })
})

describe('cleanDescription', async () => {
  const { cleanDescription } = await import('../widgets/describe')
  it('drops what the label already says and keeps the unit', () => {
    expect(cleanDescription('Set polling rate (Hz)', 'Polling rate')).toBe('Hz')
    expect(cleanDescription('Set sensitivity presets (DPI)', 'Sensitivity presets')).toBe('DPI')
    expect(cleanDescription('Set the brightness of the LEDs', 'LED Brightness')).toBe(
      'Brightness of the LEDs',
    )
  })
})

describe('profiles', async () => {
  const { pickLighting, profileValues } = await import('./logic')
  it('keeps only settings this mouse has, and never actions', () => {
    expect(
      profileValues({ z2_color: '#00ff00', rainbow_effect: true, from_other_mouse: 1 }, settings),
    ).toEqual({ z2_color: '#00ff00' })
  })
  it('picks the lighting part', () => {
    expect(
      pickLighting({ z2_color: '#00ff00', sensitivity: [800], led_brightness: '50' }, settings),
    ).toEqual({
      z2_color: '#00ff00',
    })
  })
})
