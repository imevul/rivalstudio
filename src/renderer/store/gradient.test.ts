import { describe, expect, it } from 'vitest'
import {
  colorAt,
  colorNow,
  gradientCss,
  mixHex,
  reversed,
  spreadEvenly,
  withStop,
} from './gradient'

const stops = [
  { pos: 0, color: '#ff0000' },
  { pos: 50, color: '#0000ff' },
]

describe('gradient colours', () => {
  it('mixes two colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(mixHex('#ff0000', '#0000ff', 0)).toBe('#ff0000')
    expect(mixHex('#ff0000', '#0000ff', 2)).toBe('#0000ff')
  })

  it('fades between stops and back to the first at the end of the loop', () => {
    expect(colorAt(stops, 0)).toBe('#ff0000')
    expect(colorAt(stops, 25)).toBe('#800080')
    expect(colorAt(stops, 50)).toBe('#0000ff')
    expect(colorAt(stops, 75)).toBe('#800080')
    expect(colorAt(stops, 100)).toBe('#ff0000')
    expect(colorAt([], 10)).toBe('#000000')
    expect(colorAt([{ pos: 30, color: '#00ff00' }], 80)).toBe('#00ff00')
  })

  it('reads stops in position order whatever order they are stored in', () => {
    expect(colorAt([...stops].reverse(), 25)).toBe('#800080')
  })

  it('follows the clock', () => {
    const value = { kind: 'gradient' as const, duration: 1000, stops }
    expect(colorNow(value, 250)).toBe('#800080')
    expect(colorNow(value, 1250)).toBe('#800080')
    expect(colorNow({ kind: 'solid', color: '#123456' }, 999)).toBe('#123456')
  })

  it('describes the loop for CSS', () => {
    expect(gradientCss({ kind: 'gradient', duration: 1, stops })).toBe(
      'linear-gradient(90deg, #ff0000 0%, #0000ff 50%, #ff0000 100%)',
    )
  })

  it('spreads, reverses and inserts stops', () => {
    const three = [...stops, { pos: 60, color: '#00ff00' }]
    expect(spreadEvenly(three).map((stop) => stop.pos)).toEqual([0, 33, 67])
    expect(reversed(three).map((stop) => [stop.pos, stop.color])).toEqual([
      [0, '#ff0000'],
      [40, '#00ff00'],
      [50, '#0000ff'],
    ])
    expect(withStop(stops, 25)).toEqual([
      { pos: 0, color: '#ff0000' },
      { pos: 25, color: '#800080' },
      { pos: 50, color: '#0000ff' },
    ])
  })
})
