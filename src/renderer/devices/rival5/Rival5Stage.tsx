/**
 * Rival 5, drawn for this project: left side (where the five side controls
 * live) and top (main buttons, wheel, and the ten light zones).
 */
import type { KeyboardEvent, ReactNode } from 'react'
import { buttonTag } from '../../../shared/values'
import type { StageProps } from '../registry'

const INK = '#e9ebf1'
const MUTED = '#99a1b1'

export function activate(run: (additive: boolean) => void) {
  return {
    onClick: (event: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) =>
      run(event.shiftKey || event.metaKey || event.ctrlKey),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        run(event.shiftKey)
      }
    },
  }
}

interface CalloutSpec {
  id: string
  title: string
  /** Top-left of the label box. */
  x: number
  y: number
  /** The point on the mouse the label refers to. */
  ax: number
  ay: number
  /** Which edge of the box the leader leaves from. */
  from: 'left' | 'right'
}

/** The top view keeps its own coordinates and is moved right to make room for the side view. */
const TOP_SHIFT = 100

const BOX_W = 176
const BOX_H = 42

const CALLOUTS: CalloutSpec[] = [
  // Left side view. Ordered so no leader crosses another, and placed so none
  // runs across a different button.
  { id: 'button4', title: 'Side · back', x: 24, y: 70, ax: 527, ay: 449, from: 'right' },
  { id: 'button6', title: 'Toggle · tip up', x: 24, y: 122, ax: 490, ay: 414, from: 'right' },
  { id: 'button7', title: 'Toggle · tip down', x: 24, y: 174, ax: 417, ay: 430, from: 'right' },
  { id: 'button5', title: 'Side · forward', x: 24, y: 226, ax: 404, ay: 449, from: 'right' },
  { id: 'button8', title: 'Side · front', x: 24, y: 278, ax: 358, ay: 491, from: 'right' },
  // Top view (drawn shifted right by TOP_SHIFT).
  { id: 'button1', title: 'Left button', x: 570, y: 70, ax: 816, ay: 91, from: 'right' },
  { id: 'button2', title: 'Right button', x: 980, y: 70, ax: 906, ay: 91, from: 'left' },
  { id: 'button3', title: 'Wheel click', x: 980, y: 127, ax: 870, ay: 148, from: 'left' },
  { id: 'button9', title: 'Top button', x: 980, y: 229, ax: 870, ay: 250, from: 'left' },
]

function Callout(props: {
  spec: CalloutSpec
  value: string
  selected: boolean
  onSelect: () => void
}) {
  const { spec } = props
  const startX = spec.from === 'right' ? spec.x + BOX_W : spec.x
  const midY = spec.y + BOX_H / 2
  const path =
    Math.abs(midY - spec.ay) < 1
      ? `M ${startX} ${midY} H ${spec.ax}`
      : `M ${startX} ${midY} H ${spec.ax} V ${spec.ay}`
  return (
    // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a <button>
    <g
      className="callout hotspot"
      role="button"
      tabIndex={0}
      aria-pressed={props.selected}
      aria-label={`${spec.title} (${buttonTag(spec.id)}): ${props.value}. Change mapping.`}
      data-selected={props.selected}
      {...activate(props.onSelect)}
    >
      <path
        d={path}
        fill="none"
        stroke={props.selected ? '#7cc0ff' : '#4a5263'}
        strokeWidth={1.2}
      />
      <circle cx={spec.ax} cy={spec.ay} r={3.2} fill={props.selected ? '#7cc0ff' : '#8b93a3'} />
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
      <text x={spec.x + 12} y={spec.y + 16} fontSize={10.5} fill={MUTED} letterSpacing={0.4}>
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
      <text x={spec.x + 12} y={spec.y + 33} fontSize={13.5} fontWeight={600} fill={INK}>
        {props.value.length > 22 ? `${props.value.slice(0, 21)}…` : props.value}
      </text>
    </g>
  )
}

export function Hotspot(props: {
  id: string
  label: string
  selected: boolean
  onSelect: () => void
  children: ReactNode
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a <button>
    <g
      className="hotspot"
      role="button"
      tabIndex={-1}
      aria-label={props.label}
      aria-pressed={props.selected}
      data-selected={props.selected}
      {...activate(props.onSelect)}
    >
      {props.children}
    </g>
  )
}

export const SHAPE = { className: 'shape', fill: '#1d222b', stroke: '#465064', strokeWidth: 1.4 }

/** Light zones in the top view: [setting name, label, path]. */
const STRIP_L = [
  [670, 304],
  [679, 350],
  [685, 396],
  [684, 438],
  [674, 476],
] as const
const STRIP_R = STRIP_L.map(([x, y]) => [1520 - x, y] as const)

function segment(points: readonly (readonly [number, number])[], index: number) {
  const a = points[index]
  const b = points[index + 1]
  if (!a || !b) return ''
  // Leave a small gap between neighbouring segments.
  const t = 0.1
  const ax = a[0] + (b[0] - a[0]) * t
  const ay = a[1] + (b[1] - a[1]) * t
  const bx = b[0] - (b[0] - a[0]) * t
  const by = b[1] - (b[1] - a[1]) * t
  return `M ${ax} ${ay} L ${bx} ${by}`
}

const ZONES: { name: string; label: string; d: string; width: number }[] = [
  {
    name: 'wheel_color',
    label: 'Wheel light',
    d: 'M 760 110 h 0 a 15 15 0 0 1 15 15 v 46 a 15 15 0 0 1 -30 0 v -46 a 15 15 0 0 1 15 -15 Z',
    width: 5,
  },
  { name: 'logo_color', label: 'Logo light', d: 'M 760 457 a 17 17 0 1 1 -0.01 0 Z', width: 6 },
  ...[2, 4, 6, 8].map((zone, index) => ({
    name: `z${zone}_color`,
    label: `Left strip light ${index + 1} of 4`,
    d: segment(STRIP_L, index),
    width: 9,
  })),
  ...[3, 5, 7, 9].map((zone, index) => ({
    name: `z${zone}_color`,
    label: `Right strip light ${index + 1} of 4`,
    d: segment(STRIP_R, index),
    width: 9,
  })),
]

/** The left strip as seen from the side (display only; it is edited in the top view). */
const SIDE_POINTS = [
  [392, 400],
  [440, 390],
  [490, 388],
  [535, 400],
  [566, 430],
] as const
const SIDE_STRIP = [2, 4, 6, 8].map((zone, index) => ({
  name: `z${zone}_color`,
  d: segment(SIDE_POINTS, index),
}))

const SIDE_BODY =
  'M 222 468 C 262 446, 314 420, 352 402 C 366 395, 378 391, 388 389 C 418 380, 448 375, 477 376 C 508 378, 534 391, 555 404 C 592 427, 626 450, 654 472 C 674 487, 692 502, 706 516 L 591 524 L 300 524 C 276 510, 255 496, 238 482 Z'

/** Every side control shares one gap, so the block reads as a tidy cluster. */
const SIDE_GAP = 6

export function Rival5Stage(props: StageProps) {
  const pick = (id: string) => () => props.onButton(id)
  const isSelected = (id: string) => props.selectedButton === id

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <svg> holding controls is a group
    <svg
      viewBox="0 0 1180 580"
      className="size-full"
      role="group"
      aria-label="SteelSeries Rival 5: buttons and light zones"
    >
      <defs>
        <filter id="r5-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <clipPath id="r5-side-clip">
          <path d={SIDE_BODY} />
        </clipPath>
        <linearGradient id="r5-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b2029" />
          <stop offset="1" stopColor="#12151b" />
        </linearGradient>
      </defs>

      {/* ───────── Left side view, front to the left ─────────
          A tidied diagram rather than a likeness: the controls sit on one grid
          with the same gap everywhere. From the top down: the left light strip,
          the toggle (one button that tips up or down), the slim forward and
          back buttons, then the thumb grip, which is not a button. The silver
          button sits in front of the grip. */}
      <g>
        <ellipse cx={450} cy={528} rx={230} ry={7} fill="#000" opacity={0.35} />
        <path
          d="M 240 498 C 215 496, 200 506, 170 500"
          fill="none"
          stroke="#3a4252"
          strokeWidth={5}
          strokeLinecap="round"
        />
        <circle cx={306} cy={425} r={12} fill="#1d222b" stroke="#465064" strokeWidth={1.4} />
        <path
          d={SIDE_BODY}
          fill="url(#r5-body)"
          stroke="#3a4252"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        {/* edge of the left main button */}
        <path d="M 226 476 L 355 430 L 369 400" fill="none" stroke="#2c323e" strokeWidth={1.4} />

        {/* light strip and its glow, kept inside the outline */}
        <g clipPath="url(#r5-side-clip)" pointerEvents="none">
          <g filter="url(#r5-glow)">
            {SIDE_STRIP.map((zone) => {
              const state = props.zones[zone.name]
              if (!state || state.glow <= 0) return null
              return (
                <path
                  key={zone.name}
                  d={zone.d}
                  fill="none"
                  stroke={state.color}
                  strokeWidth={14}
                  strokeLinecap="round"
                  opacity={0.55 * state.glow}
                />
              )
            })}
          </g>
          {SIDE_STRIP.map((zone) => {
            const state = props.zones[zone.name]
            return state ? (
              <path
                key={zone.name}
                d={zone.d}
                fill="none"
                stroke={state.color}
                strokeWidth={5}
                strokeLinecap="round"
              />
            ) : null
          })}
        </g>

        {/* thumb grip: a surface, not a button */}
        <rect
          x={400}
          y={458 + SIDE_GAP}
          width={130}
          height={42}
          rx={5}
          fill="#161a21"
          stroke="#2a303b"
          strokeWidth={1.2}
          strokeDasharray="3 4"
        />

        <Hotspot
          id="button6"
          label="Side toggle, tipped up"
          selected={isSelected('button6')}
          onSelect={pick('button6')}
        >
          <path {...SHAPE} strokeLinejoin="round" d="M 434 408 H 498 L 509 420 H 423 Z" />
          <path d="M 461 417 l 5 -6 l 5 6 Z" fill="#8b93a3" pointerEvents="none" />
        </Hotspot>
        <Hotspot
          id="button7"
          label="Side toggle, tipped down"
          selected={isSelected('button7')}
          onSelect={pick('button7')}
        >
          <path {...SHAPE} strokeLinejoin="round" d="M 421 422 H 511 L 522 434 H 410 Z" />
          <path d="M 461 425 l 5 6 l 5 -6 Z" fill="#8b93a3" pointerEvents="none" />
        </Hotspot>
        <Hotspot
          id="button5"
          label="Side button, forward"
          selected={isSelected('button5')}
          onSelect={pick('button5')}
        >
          <rect {...SHAPE} x={400} y={434 + SIDE_GAP} width={62} height={18} rx={5} />
        </Hotspot>
        <Hotspot
          id="button4"
          label="Side button, back"
          selected={isSelected('button4')}
          onSelect={pick('button4')}
        >
          <rect {...SHAPE} x={462 + SIDE_GAP} y={434 + SIDE_GAP} width={62} height={18} rx={5} />
        </Hotspot>
        <Hotspot
          id="button8"
          label="Side button, front"
          selected={isSelected('button8')}
          onSelect={pick('button8')}
        >
          <rect
            {...SHAPE}
            fill="#4a5364"
            x={322}
            y={476}
            width={400 - SIDE_GAP - 322}
            height={30}
            rx={5}
          />
        </Hotspot>

        <text x={464} y={556} textAnchor="middle" fontSize={11} fill="#6b7385" letterSpacing={1}>
          LEFT SIDE
        </text>
        <text
          x={236}
          y={548}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill="#99a1b1"
          letterSpacing={1}
        >
          ← FRONT
        </text>
        <text
          x={690}
          y={548}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill="#99a1b1"
          letterSpacing={1}
        >
          BACK →
        </text>
      </g>

      {/* ───────── Top view ───────── */}
      <g transform={`translate(${TOP_SHIFT} 0)`}>
        {/* light spilling from the zones */}
        <g filter="url(#r5-glow)" pointerEvents="none">
          {ZONES.map((zone) => {
            const state = props.zones[zone.name]
            if (!state || state.glow <= 0) return null
            return (
              <path
                key={zone.name}
                d={zone.d}
                fill="none"
                stroke={state.color}
                strokeWidth={zone.width + 12}
                strokeLinecap="round"
                opacity={0.75 * state.glow}
              />
            )
          })}
        </g>

        <path
          d="M 694 62 C 682 64, 676 76, 672 100 C 664 160, 652 220, 646 280 C 640 340, 640 380, 650 420 C 664 476, 704 516, 760 516 C 816 516, 856 476, 870 420 C 880 380, 880 340, 874 280 C 868 220, 856 160, 848 100 C 844 76, 838 64, 826 62 Z"
          fill="url(#r5-body)"
          stroke="#3a4252"
          strokeWidth={1.6}
        />
        <Hotspot
          id="button1"
          label="Left button"
          selected={isSelected('button1')}
          onSelect={pick('button1')}
        >
          <path
            {...SHAPE}
            d="M 744 64 H 698 C 684 66 678 78 674 100 C 666 160 654 220 648 272 L 744 292 Z"
          />
        </Hotspot>
        <Hotspot
          id="button2"
          label="Right button"
          selected={isSelected('button2')}
          onSelect={pick('button2')}
        >
          <path
            {...SHAPE}
            d="M 776 64 H 822 C 836 66 842 78 846 100 C 854 160 866 220 872 272 L 776 292 Z"
          />
        </Hotspot>
        <rect x={744} y={62} width={32} height={246} rx={9} fill="#0f1217" />
        <Hotspot
          id="button3"
          label="Wheel click"
          selected={isSelected('button3')}
          onSelect={pick('button3')}
        >
          <rect {...SHAPE} x={751} y={117} width={18} height={62} rx={9} />
          <path
            d="M 755 132 h 10 M 755 148 h 10 M 755 164 h 10"
            stroke="#465064"
            strokeWidth={1.4}
            pointerEvents="none"
          />
        </Hotspot>
        <Hotspot
          id="button9"
          label="Top button"
          selected={isSelected('button9')}
          onSelect={pick('button9')}
        >
          <rect {...SHAPE} x={750} y={226} width={20} height={48} rx={8} />
        </Hotspot>

        {/* light zones */}
        {ZONES.map((zone) => {
          const state = props.zones[zone.name]
          if (!state) return null
          const selected = props.selectedZones.includes(zone.name)
          return (
            <g key={zone.name}>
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
              {/* The control itself is a wider, invisible stroke: thin zones stay easy to hit. */}
              {/* biome-ignore lint/a11y/useSemanticElements: an SVG path cannot be a <button> */}
              <path
                className="led"
                role="button"
                tabIndex={0}
                aria-label={`${zone.label}. Select to change its colour.`}
                aria-pressed={selected}
                d={zone.d}
                fill="none"
                stroke="transparent"
                strokeWidth={zone.width + 14}
                strokeLinecap="round"
                {...activate((additive) => props.onZone(zone.name, additive))}
              />
            </g>
          )
        })}
        <path d="M 760 56 V 26" stroke="#3a4252" strokeWidth={5} strokeLinecap="round" />
        <text x={760} y={556} textAnchor="middle" fontSize={11} fill="#6b7385" letterSpacing={1}>
          TOP
        </text>
        <text x={800} y={36} fontSize={11} fontWeight={600} fill="#99a1b1" letterSpacing={1}>
          ↑ FRONT
        </text>
      </g>

      {CALLOUTS.map((spec) =>
        props.actions[spec.id] === undefined ? null : (
          <Callout
            key={spec.id}
            spec={spec}
            value={props.actions[spec.id] ?? ''}
            selected={isSelected(spec.id)}
            onSelect={pick(spec.id)}
          />
        ),
      )}
    </svg>
  )
}
