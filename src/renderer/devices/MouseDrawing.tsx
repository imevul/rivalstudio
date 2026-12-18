/**
 * One top-view drawing shared by most mouse families. A family describes
 * itself with a small `Drawing`: its outline, how many side and top buttons
 * it has, which button id sits where, and which light setting lights what.
 *
 * Drawn for this project. Buttons whose place on the mouse is not known are
 * listed under the picture instead of being pointed at a guessed spot.
 */
import type { ReactElement } from 'react'
import { buttonTag } from '../../shared/values'
import type { StageProps } from './registry'
import { activate, Hotspot, SHAPE } from './rival5/Rival5Stage'

export type Spot =
  | 'left'
  | 'right'
  | 'wheel'
  | 'top1'
  | 'sideL1'
  | 'sideL2'
  | 'sideL3'
  /** One of the two buttons on the right side; which of the two is not known. */
  | 'sideRpair'
  | 'under'
  | 'tiltL'
  | 'tiltR'

export type ZoneSpot = 'wheel' | 'logo' | 'band1' | 'band2' | 'band3' | `L${number}` | `R${number}`

export interface Drawing {
  name: string
  shape: 'ambi' | 'ergo'
  /** A thumb rest sticking out on the left. */
  wing?: boolean
  wired?: boolean
  /** A perforated shell that the lights shine through. */
  holes?: boolean
  /** Top and bottom of the three-part light band, in the drawing's own units. */
  bands?: readonly [number, number]
  sides: { left: number; right: number }
  tops: number
  /** Light segments per side strip. */
  strips?: number
  buttons: Record<string, Spot>
  /** Light setting name → what it lights. */
  zones: Record<string, readonly ZoneSpot[]>
}

export const SPOT_NAMES: Record<Spot, string> = {
  left: 'Left button',
  right: 'Right button',
  wheel: 'Wheel click',
  top1: 'Top button',
  sideL1: 'Side button, back',
  sideL2: 'Side button, forward',
  sideL3: 'Side button, front',
  sideRpair: 'Right side button',
  under: 'Button underneath',
  tiltL: 'Wheel tilt left',
  tiltR: 'Wheel tilt right',
}

const SPOT_TITLES: Record<Spot, string> = {
  left: 'Left button',
  right: 'Right button',
  wheel: 'Wheel click',
  top1: 'Top button',
  sideL1: 'Side · back',
  sideL2: 'Side · forward',
  sideL3: 'Side · front',
  sideRpair: 'Right side',
  under: 'Underneath',
  tiltL: 'Wheel tilt left',
  tiltR: 'Wheel tilt right',
}

// The mouse is drawn in a 240 × 400 box placed at (OX, OY) on the stage.
const OX = 470
const OY = 92
const BOX_W = 176
const BOX_H = 42
const LEFT_X = 214
const RIGHT_X = 790
/** Listed buttons per row, and the size of one. */
const LIST_ROW = 6
const LIST_W = 124

const OUTLINES = {
  ambi: 'M120 6C70 6 44 30 38 84C32 140 40 176 38 220C36 262 26 290 34 332C44 378 78 396 120 396C162 396 196 378 206 332C214 290 204 262 202 220C200 176 208 140 202 84C196 30 170 6 120 6Z',
  ergo: 'M116 6C70 6 46 32 42 86C38 136 46 170 40 214C36 254 22 286 30 330C40 378 76 396 122 396C172 396 212 372 220 320C226 276 214 240 210 200C206 160 208 130 200 84C192 30 164 6 116 6Z',
}
const EDGES = { ambi: { left: 38, right: 202 }, ergo: { left: 41, right: 208 } }
const WING = 'M44 186C8 198-2 250 8 292C14 314 32 318 42 300Z'
const SIDE_Y: Record<'sideL1' | 'sideL2' | 'sideL3', number> = {
  sideL1: 226,
  sideL2: 180,
  sideL3: 134,
}
const SIDE_ORDER = ['sideL1', 'sideL2', 'sideL3'] as const
const WHEEL = 'M120 48a12 12 0 0 1 12 12v34a12 12 0 0 1-24 0V60a12 12 0 0 1 12-12Z'

function anchor(spot: Spot, drawing: Drawing): { x: number; y: number; column: 'left' | 'right' } {
  const edge = EDGES[drawing.shape]
  switch (spot) {
    case 'left':
      return { x: 72, y: 92, column: 'left' }
    case 'right':
      return { x: 168, y: 92, column: 'right' }
    case 'wheel':
      return { x: 120, y: 77, column: 'right' }
    case 'top1':
      return { x: 120, y: 139, column: 'right' }
    case 'tiltL':
      return { x: 106, y: 62, column: 'left' }
    case 'tiltR':
      return { x: 134, y: 62, column: 'right' }
    case 'under':
      return { x: 120, y: 250, column: 'left' }
    case 'sideRpair':
      return { x: edge.right - 1, y: 203, column: 'right' }
    default:
      return { x: edge.left + 2, y: SIDE_Y[spot], column: 'left' }
  }
}

/** Points along a side strip, top to bottom. */
function stripPoints(count: number, mirror: boolean) {
  const points: [number, number][] = []
  for (let i = 0; i <= count; i++) {
    const t = i / count
    // A shallow curve that follows the rear flank.
    const x = 64 - 8 * Math.sin(t * Math.PI) + 12 * t * t
    const y = 232 + 116 * t
    points.push([mirror ? 240 - x : x, y])
  }
  return points
}

function stripSegment(points: [number, number][], index: number) {
  const a = points[index]
  const b = points[index + 1]
  if (!a || !b) return ''
  const gap = 0.12
  const x1 = a[0] + (b[0] - a[0]) * gap
  const y1 = a[1] + (b[1] - a[1]) * gap
  const x2 = b[0] - (b[0] - a[0]) * gap
  const y2 = b[1] - (b[1] - a[1]) * gap
  return `M${x1} ${y1}L${x2} ${y2}`
}

interface Placed {
  id: string
  title: string
  x: number
  y: number
  ax: number
  ay: number
  column: 'left' | 'right'
}

/** Stacks the label boxes of one column next to what they point at, without overlap. */
function placeColumn(items: Placed[]) {
  const step = BOX_H + 8
  items.sort((a, b) => a.ay - b.ay)
  let previous = Number.NEGATIVE_INFINITY
  for (const item of items) {
    item.y = Math.max(item.ay - BOX_H / 2, previous + step, 40)
    previous = item.y
  }
  const overflow = previous + BOX_H - 500
  if (overflow > 0) for (const item of items) item.y = Math.max(40, item.y - overflow)
  return items
}

function buttonTitle(id: string) {
  const numbered = id.match(/^button(\d+)$/)
  return numbered ? `Button ${numbered[1]}` : id
}

/** Everything about a drawing that does not change while it is on screen. */
function geometryOf(drawing: Drawing) {
  const outline = OUTLINES[drawing.shape]
  const edge = EDGES[drawing.shape]
  const id = `md-${drawing.name.replace(/\W+/g, '-').toLowerCase()}`
  const spotOf = (spot: Spot) =>
    Object.entries(drawing.buttons)
      .filter(([, where]) => where === spot)
      .map(([button]) => button)

  const placed: Placed[] = []
  for (const [button, spot] of Object.entries(drawing.buttons)) {
    const at = anchor(spot, drawing)
    const twins = spotOf(spot)
    const offset = twins.length > 1 ? (twins.indexOf(button) - (twins.length - 1) / 2) * 30 : 0
    placed.push({
      id: button,
      title: SPOT_TITLES[spot],
      x: at.column === 'left' ? LEFT_X : RIGHT_X,
      y: 0,
      ax: OX + at.x,
      ay: OY + at.y + offset,
      column: at.column,
    })
  }
  const callouts = [
    ...placeColumn(placed.filter((item) => item.column === 'left')),
    ...placeColumn(placed.filter((item) => item.column === 'right')),
  ]

  const [bandTop, bandBottom] = drawing.bands ?? [0, 0]
  const bandHeight = (bandBottom - bandTop) / 3
  const bandOf = (y: number) => Math.min(2, Math.max(0, Math.floor((y - bandTop) / bandHeight)))
  const holes: { x: number; y: number; band: number }[] = []
  if (drawing.holes && drawing.bands) {
    let row = 0
    for (let y = bandTop + 10; y < bandBottom - 14; y += 13, row++) {
      for (let x = 62 + (row % 2) * 7; x <= 180; x += 14) {
        if (Math.hypot(x - 120, y - 318) < 26) continue
        holes.push({ x, y, band: bandOf(y) })
      }
    }
  }
  const left = stripPoints(drawing.strips ?? 0, false)
  const right = stripPoints(drawing.strips ?? 0, true)

  interface ZoneShape {
    key: string
    name: string
    label: string
    kind: 'stroke' | 'band'
    d: string
    width: number
    band: number
  }
  const zoneShapes: ZoneShape[] = []
  for (const [name, spots] of Object.entries(drawing.zones)) {
    for (const spot of spots) {
      const base = { key: `${name}-${spot}`, name, band: -1 }
      if (spot === 'wheel') {
        zoneShapes.push({ ...base, label: 'Wheel light', kind: 'stroke', d: WHEEL, width: 4.5 })
      } else if (spot === 'logo') {
        const d = 'M120 300a18 18 0 1 1-0.01 0Z'
        zoneShapes.push({ ...base, label: 'Logo light', kind: 'stroke', d, width: 6 })
      } else if (spot.startsWith('band')) {
        const band = Number(spot.slice(4)) - 1
        const label = `${['Top', 'Middle', 'Bottom'][band]} light`
        zoneShapes.push({ ...base, label, kind: 'band', d: outline, width: 9, band })
      } else {
        const index = Number(spot.slice(1)) - 1
        const isLeft = spot.startsWith('L')
        zoneShapes.push({
          ...base,
          label: `${isLeft ? 'Left' : 'Right'} strip light ${index + 1}`,
          kind: 'stroke',
          d: stripSegment(isLeft ? left : right, index),
          width: 9,
        })
      }
    }
  }

  return { outline, edge, id, spotOf, callouts, bandTop, bandHeight, holes, zoneShapes }
}

const geometries = new WeakMap<Drawing, ReturnType<typeof geometryOf>>()

export function MouseStage(props: StageProps & { drawing: Drawing }) {
  const { drawing } = props
  let geometry = geometries.get(drawing)
  if (!geometry) {
    geometry = geometryOf(drawing)
    geometries.set(drawing, geometry)
  }
  const { outline, edge, id, spotOf, callouts, bandTop, bandHeight, holes, zoneShapes } = geometry
  {
    const isSelected = (button: string) => props.selectedButton === button
    const pick = (button: string) => () => props.onButton(button)
    const unplaced = Object.keys(props.actions).filter(
      (button) => !(button in drawing.buttons) && !button.startsWith('scroll'),
    )
    const listRows = Math.ceil(unplaced.length / LIST_ROW)
    const listX = 590 - (Math.min(unplaced.length, LIST_ROW) * LIST_W - 8) / 2
    const litBands = zoneShapes.filter((zone) => zone.kind === 'band' && props.zones[zone.name])

    /** A drawn control: a hotspot when a button id is known for it, a plain shape otherwise. */
    const control = (spot: Spot, shape: ReactElement, key: string) => {
      const button = spotOf(spot)[0]
      return button && spotOf(spot).length === 1 && props.actions[button] !== undefined ? (
        <Hotspot
          key={key}
          id={button}
          label={SPOT_NAMES[spot]}
          selected={isSelected(button)}
          onSelect={pick(button)}
        >
          {shape}
        </Hotspot>
      ) : (
        <g key={key}>{shape}</g>
      )
    }

    return (
      // biome-ignore lint/a11y/useSemanticElements: an <svg> holding controls is a group
      <svg
        viewBox={`194 24 792 ${listRows > 0 ? 492 + listRows * 48 : 500}`}
        className="size-full"
        role="group"
        aria-label={`${drawing.name}: buttons and light zones`}
      >
        <defs>
          <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1b2029" />
            <stop offset="1" stopColor="#12151b" />
          </linearGradient>
          <clipPath id={`${id}-clip`}>
            <path d={outline} />
          </clipPath>
          {[0, 1, 2].map((band) => (
            <clipPath key={band} id={`${id}-band${band}`}>
              <rect x={-20} y={bandTop + band * bandHeight} width={280} height={bandHeight} />
            </clipPath>
          ))}
        </defs>

        <g transform={`translate(${OX} ${OY})`}>
          <ellipse cx={120} cy={398} rx={104} ry={9} fill="#000" opacity={0.3} />
          {drawing.wired && (
            <path d="M120 6V-34" stroke="#3a4252" strokeWidth={5} strokeLinecap="round" />
          )}

          {/* the light band glows out from under the shell */}
          {litBands.map((zone) => {
            const state = props.zones[zone.name]
            return state && state.glow > 0 ? (
              <g key={zone.key} clipPath={`url(#${id}-band${zone.band})`} pointerEvents="none">
                <path
                  d={outline}
                  fill="none"
                  stroke={state.color}
                  strokeWidth={16}
                  opacity={0.6 * state.glow}
                  filter={`url(#${id}-glow)`}
                />
              </g>
            ) : null
          })}

          {drawing.wing && <path d={WING} fill="#161a21" stroke="#3a4252" strokeWidth={1.6} />}
          {Array.from({ length: drawing.sides.left }, (_, index) => {
            const spot = SIDE_ORDER[index]
            return spot
              ? control(
                  spot,
                  <rect
                    {...SHAPE}
                    x={edge.left - 5}
                    y={SIDE_Y[spot] - 20}
                    width={12}
                    height={40}
                    rx={5}
                  />,
                  spot,
                )
              : null
          })}
          {Array.from({ length: drawing.sides.right }, (_, index) => (
            <rect
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of identical shapes
              key={index}
              {...SHAPE}
              x={edge.right - 7}
              y={206 - index * 46}
              width={12}
              height={40}
              rx={5}
            />
          ))}

          <path d={outline} fill={`url(#${id}-body)`} stroke="#3a4252" strokeWidth={1.6} />

          {/* main buttons: the two halves in front of the seam */}
          <g clipPath={`url(#${id}-clip)`}>
            {control(
              'left',
              <path {...SHAPE} fill="#171b23" strokeWidth={1.2} d="M0 0H118V150Q70 168 0 164Z" />,
              'left',
            )}
            {control(
              'right',
              <path
                {...SHAPE}
                fill="#171b23"
                strokeWidth={1.2}
                d="M240 0H122V150Q170 168 240 164Z"
              />,
              'right',
            )}
          </g>
          <path d={outline} fill="none" stroke="#3a4252" strokeWidth={1.6} />

          {holes.map((hole) => {
            const zone = litBands.find((item) => item.band === hole.band)
            const state = zone ? props.zones[zone.name] : undefined
            return (
              <circle
                key={`${hole.x}-${hole.y}`}
                cx={hole.x}
                cy={hole.y}
                r={3.4}
                fill={state && state.glow > 0 ? state.color : '#0c0e12'}
                opacity={state && state.glow > 0 ? 0.35 + 0.65 * state.glow : 1}
                pointerEvents="none"
              />
            )
          })}

          {control('wheel', <path {...SHAPE} d={WHEEL} />, 'wheel')}
          {drawing.tops > 0 &&
            control(
              'top1',
              <rect {...SHAPE} x={110} y={124} width={20} height={30} rx={8} />,
              'top1',
            )}
          {spotOf('under').length > 0 &&
            control(
              'under',
              <circle {...SHAPE} cx={120} cy={250} r={11} strokeDasharray="3 3" />,
              'under',
            )}

          {/* light zones */}
          {zoneShapes.map((zone) => {
            const state = props.zones[zone.name]
            if (!state) return null
            const selected = props.selectedZones.includes(zone.name)
            const control = {
              className: 'led',
              role: 'button',
              tabIndex: 0,
              'aria-label': `${zone.label}. Select to change its colour.`,
              'aria-pressed': selected,
              ...activate((additive) => props.onZone(zone.name, additive)),
            }
            if (zone.kind === 'band') {
              return (
                <g key={zone.key} clipPath={`url(#${id}-band${zone.band})`}>
                  <g clipPath={`url(#${id}-clip)`}>
                    <path
                      d={outline}
                      fill="none"
                      stroke={state.color}
                      strokeWidth={zone.width}
                      pointerEvents="none"
                    />
                    <rect
                      {...control}
                      x={0}
                      y={bandTop + zone.band * bandHeight}
                      width={240}
                      height={bandHeight}
                      fill="transparent"
                      stroke="transparent"
                      strokeWidth={3}
                    />
                  </g>
                  {selected && (
                    <path
                      d={outline}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={3}
                      pointerEvents="none"
                    />
                  )}
                </g>
              )
            }
            return (
              <g key={zone.key}>
                {state.glow > 0 && (
                  <path
                    d={zone.d}
                    fill="none"
                    stroke={state.color}
                    strokeWidth={zone.width + 6}
                    strokeLinecap="round"
                    opacity={0.5 * state.glow}
                    filter={`url(#${id}-glow)`}
                    pointerEvents="none"
                  />
                )}
                {selected && (
                  <path
                    d={zone.d}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={zone.width + 7}
                    strokeLinecap="round"
                  />
                )}
                {selected && (
                  <path
                    d={zone.d}
                    fill="none"
                    stroke="#0c0e12"
                    strokeWidth={zone.width + 3.5}
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={zone.d}
                  fill="none"
                  stroke={state.color}
                  strokeWidth={zone.width}
                  strokeLinecap="round"
                  pointerEvents="none"
                />
                <path
                  {...control}
                  d={zone.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={zone.width + 14}
                  strokeLinecap="round"
                />
              </g>
            )
          })}

          <text x={150} y={-22} fontSize={11} fontWeight={600} fill="#99a1b1" letterSpacing={1}>
            ↑ FRONT
          </text>
        </g>

        {callouts.map((spec) => {
          const value = props.actions[spec.id]
          if (value === undefined) return null
          const selected = isSelected(spec.id)
          const startX = spec.column === 'left' ? spec.x + BOX_W : spec.x
          const stub = spec.column === 'left' ? 16 : -16
          const midY = spec.y + BOX_H / 2
          return (
            // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a <button>
            <g
              key={spec.id}
              className="callout hotspot"
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={`${spec.title} (${buttonTag(spec.id)}): ${value}. Change mapping.`}
              data-selected={selected}
              {...activate(pick(spec.id))}
            >
              <path
                d={`M${startX} ${midY}h${stub}L${spec.ax} ${spec.ay}`}
                fill="none"
                stroke={selected ? '#7cc0ff' : '#4a5263'}
                strokeWidth={1.2}
              />
              <circle cx={spec.ax} cy={spec.ay} r={3.2} fill={selected ? '#7cc0ff' : '#8b93a3'} />
              <rect
                className="callout-box"
                x={spec.x}
                y={spec.y}
                width={BOX_W}
                height={BOX_H}
                rx={9}
                fill="#13161c"
                stroke="#2c323e"
                strokeWidth={1.2}
              />
              <text
                x={spec.x + 12}
                y={spec.y + 16}
                fontSize={10.5}
                fill="#99a1b1"
                letterSpacing={0.4}
              >
                {spec.title.toUpperCase()}
              </text>
              <text
                x={spec.x + BOX_W - 10}
                y={spec.y + 16}
                fontSize={10}
                fill="#6b7385"
                textAnchor="end"
                fontFamily="ui-monospace, monospace"
              >
                {buttonTag(spec.id)}
              </text>
              <text x={spec.x + 12} y={spec.y + 33} fontSize={13.5} fontWeight={600} fill="#e9ebf1">
                {value.length > 22 ? `${value.slice(0, 21)}…` : value}
              </text>
            </g>
          )
        })}

        {/* buttons whose place on the mouse is not known: listed, not pointed at */}
        {unplaced.length > 0 && (
          <text x={listX} y={511} fontSize={10.5} fill="#6b7385" letterSpacing={0.6}>
            OTHER BUTTONS · NOT ON THE DRAWING YET
          </text>
        )}
        {unplaced.map((button, index) => {
          const x = listX + (index % LIST_ROW) * LIST_W
          const y = 519 + Math.floor(index / LIST_ROW) * 48
          const value = props.actions[button] ?? ''
          const selected = isSelected(button)
          return (
            // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a <button>
            <g
              key={button}
              className="callout hotspot"
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={`${buttonTitle(button)}: ${value}. Change mapping.`}
              data-selected={selected}
              {...activate(pick(button))}
            >
              <rect
                className="callout-box"
                x={x}
                y={y}
                width={LIST_W - 8}
                height={40}
                rx={8}
                fill="#13161c"
                stroke="#2c323e"
                strokeWidth={1.2}
              />
              <text x={x + 9} y={y + 15} fontSize={9.5} fill="#99a1b1" letterSpacing={0.4}>
                {buttonTitle(button).toUpperCase()}
              </text>
              <text x={x + 9} y={y + 31} fontSize={12} fontWeight={600} fill="#e9ebf1">
                {value.length > 16 ? `${value.slice(0, 15)}…` : value}
              </text>
            </g>
          )
        })}
      </svg>
    )
  }
}
