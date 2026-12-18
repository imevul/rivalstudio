import type { ComponentType } from 'react'
import type { Hello } from '../../shared/protocol'
import { buttonTag, splitCombo } from '../../shared/values'
import { DRAWINGS } from './families'
import { type Drawing, SPOT_NAMES } from './MouseDrawing'
import { Rival5Stage } from './rival5/Rival5Stage'

export interface StageProps {
  /** Zone setting name → the colour to show (already dimmed by brightness). */
  zones: Record<string, { color: string; glow: number }>
  selectedZones: readonly string[]
  onZone: (name: string, additive: boolean) => void
  /** Button id → what it currently does, in words. */
  actions: Record<string, string>
  selectedButton: string | null
  onButton: (id: string) => void
}

export interface DeviceLayout {
  /** What each physical button is called on this mouse. */
  buttonNames: Record<string, string>
  /** Short names for LED zones, by setting name. */
  zoneNames: Record<string, string>
  zoneGroups: { id: string; label: string; zones: string[] }[]
  /** A drawing made for this one family. */
  Stage: ComponentType<StageProps> | null
  /** Otherwise: what the shared drawing should show. */
  drawing: Drawing | null
}

const GENERIC_BUTTONS: Record<string, string> = {
  button1: 'Left button',
  button2: 'Right button',
  button3: 'Wheel click',
  button4: 'Side button, back',
  button5: 'Side button, forward',
  scrollup: 'Scroll up',
  scrolldown: 'Scroll down',
  tiltleft: 'Wheel tilt left',
  tiltright: 'Wheel tilt right',
}

const generic: DeviceLayout = {
  buttonNames: {},
  zoneNames: {},
  zoneGroups: [],
  Stage: null,
  drawing: null,
}

const left = ['z2_color', 'z4_color', 'z6_color', 'z8_color']
const right = ['z3_color', 'z5_color', 'z7_color', 'z9_color']

const layouts: Record<string, DeviceLayout> = {
  rival5: {
    buttonNames: {
      button6: 'Side toggle, tipped up',
      button7: 'Side toggle, tipped down',
      button8: 'Side button, front',
      button9: 'Top button',
    },
    zoneNames: {
      wheel_color: 'Wheel',
      logo_color: 'Logo',
      z2_color: 'Left 1',
      z4_color: 'Left 2',
      z6_color: 'Left 3',
      z8_color: 'Left 4',
      z3_color: 'Right 1',
      z5_color: 'Right 2',
      z7_color: 'Right 3',
      z9_color: 'Right 4',
    },
    zoneGroups: [
      { id: 'all', label: 'All', zones: ['wheel_color', 'logo_color', ...left, ...right] },
      { id: 'left', label: 'Left strip', zones: left },
      { id: 'right', label: 'Right strip', zones: right },
    ],
    Stage: Rival5Stage,
    drawing: null,
  },
}

const ZONE_NAMES: Record<string, string> = {
  wheel: 'Wheel',
  logo: 'Logo',
  band1: 'Top',
  band2: 'Middle',
  band3: 'Bottom',
}

/** Names and groups for a family that uses the shared drawing. */
function fromDrawing(drawing: Drawing): DeviceLayout {
  const buttonNames: Record<string, string> = {}
  const spots = Object.values(drawing.buttons)
  for (const [button, spot] of Object.entries(drawing.buttons)) {
    const shared = spots.filter((item) => item === spot).length > 1
    const number = button.match(/\d+$/)?.[0]
    buttonNames[button] = shared && number ? `${SPOT_NAMES[spot]} (${number})` : SPOT_NAMES[spot]
  }
  const zoneNames: Record<string, string> = {}
  const left: string[] = []
  const right: string[] = []
  for (const [name, where] of Object.entries(drawing.zones)) {
    const first = where[0]
    if (!first) continue
    const strip = first.match(/^([LR])(\d+)$/)
    if (strip) {
      zoneNames[name] = `${strip[1] === 'L' ? 'Left' : 'Right'} ${strip[2]}`
      ;(strip[1] === 'L' ? left : right).push(name)
    } else if (where.length === 1) {
      zoneNames[name] = ZONE_NAMES[first] ?? name
    }
  }
  const zoneGroups =
    left.length > 0
      ? [
          { id: 'all', label: 'All', zones: Object.keys(drawing.zones) },
          { id: 'left', label: 'Left strip', zones: left },
          { id: 'right', label: 'Right strip', zones: right },
        ]
      : []
  return { buttonNames, zoneNames, zoneGroups, Stage: null, drawing }
}

const drawn = new Map<string, DeviceLayout>()

export function layoutFor(family: string): DeviceLayout {
  const own = layouts[family]
  if (own) return own
  const drawing = DRAWINGS[family]
  if (!drawing) return generic
  let layout = drawn.get(family)
  if (!layout) {
    layout = fromDrawing(drawing)
    drawn.set(family, layout)
  }
  return layout
}

export function buttonName(layout: DeviceLayout, id: string, fallback: string) {
  return layout.buttonNames[id] ?? GENERIC_BUTTONS[id] ?? fallback.replace(/(\D)(\d)/, '$1 $2')
}

const MOUSE_ACTIONS: Record<string, string> = {
  button1: 'Left click',
  button2: 'Right click',
  button3: 'Middle click',
  button4: 'Back',
  button5: 'Forward',
  scrollup: 'Scroll up',
  scrolldown: 'Scroll down',
  tiltleft: 'Tilt left',
  tiltright: 'Tilt right',
  disabled: 'Disabled',
  dpi: 'DPI cycle',
  os: 'OS default',
}

/** What an action id means, in words: "Left click", "Key F13", "Volume up". */
const MODIFIER_LABELS: Record<string, string> = {
  leftctrl: 'Ctrl',
  leftshift: 'Shift',
  leftalt: 'Alt',
  leftsuper: 'Super',
  rightctrl: 'Right Ctrl',
  rightshift: 'Right Shift',
  rightalt: 'Right Alt',
  rightsuper: 'Right Super',
}

/** A key's short name inside a combination: `Ctrl`, `F12`. */
export function keyLabel(id: string, keys: readonly { id: string; label: string }[]): string {
  return MODIFIER_LABELS[id] ?? keys.find((item) => item.id === id)?.label ?? id
}

/** A button's name with rivalcfg's number for it: `Side · front (B8)`. */
export function numberedButtonName(layout: DeviceLayout, id: string, fallback: string) {
  return `${buttonName(layout, id, fallback)} (${buttonTag(id)})`
}

export function describeAction(action: string, hello: Hello, layout = 'qwerty'): string {
  const fixed = MOUSE_ACTIONS[action]
  if (fixed) return fixed
  const button = action.match(/^button(\d+)$/)
  if (button) return `Mouse button ${button[1]}`
  const keys = hello.keys.layouts[layout] ?? []
  const parts = splitCombo(action)
  if (parts.length > 1) return parts.map((part) => keyLabel(part, keys)).join('+')
  const key = keys.find((item) => item.id === action)
  if (key) return `Key ${key.label}`
  const media = hello.keys.multimedia.find((item) => item.id === action)
  if (media) return media.label
  return action
}

export function zoneName(layout: DeviceLayout, name: string, label: string) {
  return (
    layout.zoneNames[name] ??
    label
      .replace(/\s*(LED)?\s*colou?rs?( and effects)?$/i, '')
      .replace(/\s+LED$/i, '')
      .trim()
  )
}
