/** Colour maths for animated light zones. Pure, so it can be tested without a screen. */
import type { GradientValue } from '../../shared/protocol'

export type Animated = Extract<GradientValue, { kind: 'gradient' }>
export type Stop = Animated['stops'][number]

function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** The colour `amount` of the way from `from` to `to` (0…1). */
export function mixHex(from: string, to: string, amount: number): string {
  const a = channels(from)
  const b = channels(to)
  const t = Math.min(1, Math.max(0, amount))
  return `#${a
    .map((channel, index) =>
      Math.round(channel + ((b[index] ?? 0) - channel) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

export function sortedStops(stops: readonly Stop[]): Stop[] {
  return [...stops].sort((a, b) => a.pos - b.pos)
}

/**
 * The colour at `percent` (0…100) of the loop. The loop is closed: after the
 * last stop it fades back to the first, which it reaches at 100%.
 */
export function colorAt(stops: readonly Stop[], percent: number): string {
  const ordered = sortedStops(stops)
  const first = ordered[0]
  if (!first) return '#000000'
  const at = ((percent % 100) + 100) % 100
  if (at <= first.pos) return first.color
  for (let index = 1; index < ordered.length; index++) {
    const from = ordered[index - 1]
    const to = ordered[index]
    if (!from || !to || at > to.pos) continue
    return to.pos === from.pos
      ? to.color
      : mixHex(from.color, to.color, (at - from.pos) / (to.pos - from.pos))
  }
  const last = ordered[ordered.length - 1] ?? first
  return last.pos >= 100
    ? last.color
    : mixHex(last.color, first.color, (at - last.pos) / (100 - last.pos))
}

/** What a zone shows `elapsedMs` into its animation. */
export function colorNow(value: GradientValue, elapsedMs: number): string {
  if (value.kind === 'solid') return value.color
  const duration = Math.max(1, value.duration)
  return colorAt(value.stops, ((elapsedMs % duration) / duration) * 100)
}

/** The loop as a CSS background, left to right. */
export function gradientCss(value: GradientValue): string {
  if (value.kind === 'solid') return value.color
  const ordered = sortedStops(value.stops)
  const first = ordered[0]
  if (!first) return '#000000'
  const parts = ordered.map((stop) => `${stop.color} ${stop.pos}%`)
  return `linear-gradient(90deg, ${parts.join(', ')}, ${first.color} 100%)`
}

/** Keeps the colours and their order, and spaces them equally over the loop. */
export function spreadEvenly(stops: readonly Stop[]): Stop[] {
  const ordered = sortedStops(stops)
  return ordered.map((stop, index) => ({
    ...stop,
    pos: Math.round((index * 100) / ordered.length),
  }))
}

/** Plays the loop backwards. */
export function reversed(stops: readonly Stop[]): Stop[] {
  return sortedStops(stops.map((stop) => ({ ...stop, pos: stop.pos === 0 ? 0 : 100 - stop.pos })))
}

/** A new stop at `pos`, coloured as the loop already is there. */
export function withStop(stops: readonly Stop[], pos: number): Stop[] {
  return sortedStops([...stops, { pos, color: colorAt(stops, pos) }])
}

const loop = (...colors: string[]): Stop[] =>
  colors.map((color, index) => ({ color, pos: Math.round((index * 100) / colors.length) }))

export const PRESETS: { id: string; label: string; duration: number; stops: Stop[] }[] = [
  {
    id: 'rainbow',
    label: 'Rainbow',
    duration: 5000,
    stops: loop('#ff0000', '#ffd000', '#00e000', '#00c8ff', '#2b6bff', '#ff2bd6'),
  },
  { id: 'breathe', label: 'Breathe', duration: 3000, stops: loop('#00c8ff', '#000000') },
  {
    id: 'fire',
    label: 'Fire',
    duration: 2500,
    stops: loop('#ff1800', '#ff7a00', '#ffd000', '#ff7a00'),
  },
  { id: 'ocean', label: 'Ocean', duration: 6000, stops: loop('#2b6bff', '#00d68f', '#00c8ff') },
  { id: 'dusk', label: 'Dusk', duration: 8000, stops: loop('#8a3dff', '#ff2bd6', '#ff7a00') },
]
