import { describe, expect, it } from 'vitest'
import {
  buttonTag,
  type Capture,
  captureStep,
  EMPTY_CAPTURE,
  isCombo,
  joinCombo,
  splitCombo,
} from './values'

describe('key combinations', () => {
  it('splits and joins, modifiers first and without repeats', () => {
    expect(splitCombo('LeftCtrl+leftshift+F12')).toEqual(['leftctrl', 'leftshift', 'f12'])
    expect(joinCombo(['f12', 'leftshift', 'leftctrl', 'leftshift'])).toBe('leftctrl+leftshift+f12')
    expect(isCombo('f12')).toBe(false)
    expect(isCombo('leftctrl+f12')).toBe(true)
  })
  it('keeps a key whose own name ends in a plus sign whole', () => {
    expect(splitCombo('keypad+')).toEqual(['keypad+'])
    expect(isCombo('keypad+')).toBe(false)
    expect(splitCombo('leftctrl+keypad+')).toEqual(['leftctrl', 'keypad+'])
  })
  it('names buttons the way rivalcfg numbers them', () => {
    expect(buttonTag('button8')).toBe('B8')
    expect(buttonTag('scrollup')).toBe('S↑')
  })
})

describe('captureStep: when a binding is complete', () => {
  /** Feeds key events (`+key` down, `-key` up) and returns what was committed, if anything. */
  const run = (events: string[], maxKeys = 4) => {
    let state: Capture = EMPTY_CAPTURE
    for (const event of events) {
      const next = captureStep(
        state,
        { type: event.startsWith('+') ? 'down' : 'up', key: event.slice(1) },
        maxKeys,
      )
      if (next.commit) return next.commit
      state = next.state
    }
    return null
  }

  it('a plain key is that key, at once', () => {
    expect(run(['+f12'])).toBe('f12')
  })
  it('modifiers held plus a key complete on the key', () => {
    expect(run(['+leftctrl', '+leftshift', '+f12'])).toBe('leftctrl+leftshift+f12')
    // Still waiting while only modifiers are down.
    expect(run(['+leftctrl', '+leftshift'])).toBeNull()
  })
  it('modifiers alone complete when everything is released', () => {
    expect(run(['+leftctrl', '-leftctrl'])).toBe('leftctrl')
    expect(run(['+leftctrl', '+leftshift', '-leftctrl'])).toBeNull()
    expect(run(['+leftctrl', '+leftshift', '-leftctrl', '-leftshift'])).toBe('leftctrl+leftshift')
  })
  it('a modifier let go before the key still counts: it was part of the press', () => {
    expect(run(['+leftctrl', '+leftshift', '-leftshift', '+a'])).toBe('leftctrl+leftshift+a')
  })
  it('never holds more keys than the mouse can send', () => {
    const many = ['+leftctrl', '+leftshift', '+leftalt', '+leftsuper']
    expect(run([...many, '+a'])).toBe('leftctrl+leftshift+leftalt+a')
    expect(
      run([
        ...many,
        '+rightctrl',
        '-leftctrl',
        ...many.slice(1).map((k) => `-${k.slice(1)}`),
        '-rightctrl',
      ]),
    ).toBe('leftctrl+leftshift+leftalt+leftsuper')
  })
  it('a mouse with one key per button takes the first key, modifier or not', () => {
    expect(run(['+leftctrl'], 1)).toBe('leftctrl')
    expect(run(['+f12'], 1)).toBe('f12')
  })
})
