/**
 * Browser `KeyboardEvent.code` → USB HID keyboard usage (HID Usage Tables,
 * Keyboard/Keypad page). `code` names the physical key, so capture works the
 * same on every keyboard layout.
 */
const table: Record<string, number> = {
  Enter: 40,
  Escape: 41,
  Backspace: 42,
  Tab: 43,
  Space: 44,
  Minus: 45,
  Equal: 46,
  BracketLeft: 47,
  BracketRight: 48,
  Backslash: 49,
  IntlHash: 50,
  Semicolon: 51,
  Quote: 52,
  Backquote: 53,
  Comma: 54,
  Period: 55,
  Slash: 56,
  CapsLock: 57,
  PrintScreen: 70,
  ScrollLock: 71,
  Pause: 72,
  Insert: 73,
  Home: 74,
  PageUp: 75,
  Delete: 76,
  End: 77,
  PageDown: 78,
  ArrowRight: 79,
  ArrowLeft: 80,
  ArrowDown: 81,
  ArrowUp: 82,
  NumLock: 83,
  NumpadDivide: 84,
  NumpadMultiply: 85,
  NumpadSubtract: 86,
  NumpadAdd: 87,
  NumpadEnter: 88,
  Numpad0: 98,
  NumpadDecimal: 99,
  IntlBackslash: 100,
  ContextMenu: 101,
  ControlLeft: 224,
  ShiftLeft: 225,
  AltLeft: 226,
  MetaLeft: 227,
  ControlRight: 228,
  ShiftRight: 229,
  AltRight: 230,
  MetaRight: 231,
}
for (let i = 0; i < 26; i++) table[`Key${String.fromCharCode(65 + i)}`] = 4 + i
for (let i = 1; i <= 9; i++) {
  table[`Digit${i}`] = 29 + i
  table[`Numpad${i}`] = 88 + i
}
table.Digit0 = 39
for (let i = 1; i <= 12; i++) table[`F${i}`] = 57 + i
for (let i = 13; i <= 24; i++) table[`F${i}`] = 91 + i

export function hidUsageOf(code: string): number | undefined {
  return table[code]
}
