/** rivalcfg's help text, minus what the label already says. */
export function cleanDescription(description: string, label: string) {
  let text = description.trim().replace(/^Set (the )?/i, '')
  const plain = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  if (plain(text).startsWith(plain(label))) {
    // "Polling rate (Hz)" under the label "Polling rate" → just "Hz".
    text = text.match(/\(([^)]+)\)\s*$/)?.[1] ?? ''
  }
  return text.charAt(0).toUpperCase() + text.slice(1)
}
