import { useEffect, useState } from 'react'
import {
  Button,
  ColorArea,
  ColorSlider,
  ColorThumb,
  Dialog,
  DialogTrigger,
  Popover,
  parseColor,
  SliderTrack,
} from 'react-aria-components'

const HEX = /^#[0-9a-f]{6}$/

/** A small set of clear, distinct LED colours, plus off. */
export const SWATCHES = [
  '#ff1800',
  '#ff7a00',
  '#ffd000',
  '#55e000',
  '#00d68f',
  '#00c8ff',
  '#2b6bff',
  '#8a3dff',
  '#ff2bd6',
  '#ffffff',
  '#000000',
]

function normalizeHex(text: string): string | null {
  let value = text.trim().toLowerCase()
  if (!value.startsWith('#')) value = `#${value}`
  if (/^#[0-9a-f]{3}$/.test(value)) {
    value = `#${[...value.slice(1)].map((digit) => digit + digit).join('')}`
  }
  return HEX.test(value) ? value : null
}

export function HexInput(props: {
  value: string
  onChange: (hex: string) => void
  label: string
  mixed?: boolean
}) {
  const [text, setText] = useState(props.value)
  useEffect(() => setText(props.value), [props.value])
  const commit = () => {
    const hex = normalizeHex(text)
    if (hex) props.onChange(hex)
    else setText(props.value)
  }
  return (
    <input
      aria-label={props.label}
      className="field w-24 font-mono text-[0.92em] uppercase"
      spellCheck={false}
      maxLength={7}
      value={props.mixed && text === props.value ? '' : text}
      placeholder={props.mixed ? 'Mixed' : '#RRGGBB'}
      onChange={(event) => {
        setText(event.target.value)
        const hex = normalizeHex(event.target.value)
        if (hex && event.target.value.trim().length >= 6) props.onChange(hex)
      }}
      onBlur={commit}
      onKeyDown={(event) => event.key === 'Enter' && commit()}
    />
  )
}

/** Saturation/brightness square, hue strip, hex field and swatches. */
export function ColorEditor(props: {
  value: string
  onChange: (hex: string) => void
  label: string
  /** Several zones with different colours are selected. */
  mixed?: boolean
}) {
  // Hue is kept locally: black and greys have none, and it must not jump while dragging.
  const [color, setColor] = useState(() => parseColor(props.value).toFormat('hsb'))
  useEffect(() => {
    setColor((current) =>
      current.toString('hex').toLowerCase() === props.value
        ? current
        : parseColor(props.value).toFormat('hsb'),
    )
  }, [props.value])

  const update = (next: typeof color) => {
    setColor(next)
    const hex = next.toString('hex').toLowerCase()
    if (hex !== props.value || props.mixed) props.onChange(hex)
  }

  return (
    <div className="flex flex-col gap-3">
      <ColorArea
        aria-label={`${props.label}: saturation and brightness`}
        value={color}
        onChange={update}
        colorSpace="hsb"
        xChannel="saturation"
        yChannel="brightness"
        className="h-36 w-full rounded-lg"
      >
        <ColorThumb className="color-thumb" />
      </ColorArea>
      <ColorSlider
        aria-label={`${props.label}: hue`}
        value={color}
        onChange={update}
        colorSpace="hsb"
        channel="hue"
      >
        <SliderTrack className="h-3.5 w-full rounded-full">
          <ColorThumb className="color-thumb top-1/2" />
        </SliderTrack>
      </ColorSlider>
      <div className="flex items-center gap-2">
        <span
          className="swatch size-8 shrink-0"
          style={{
            background: props.mixed
              ? 'conic-gradient(#ff1800, #ffd000, #00d68f, #2b6bff, #ff2bd6, #ff1800)'
              : props.value,
          }}
        />
        <HexInput
          label={`${props.label}: hex colour`}
          value={props.value}
          onChange={props.onChange}
          {...(props.mixed ? { mixed: true } : {})}
        />
        <span className="text-faint text-xs">
          {props.mixed ? 'Different colours selected' : ''}
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings its own layout quirks */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick colours">
        {SWATCHES.map((hex) => (
          <button
            key={hex}
            type="button"
            title={hex === '#000000' ? 'Off (black)' : hex.toUpperCase()}
            aria-label={hex === '#000000' ? 'Off (black)' : `Colour ${hex}`}
            aria-pressed={!props.mixed && props.value === hex}
            className="swatch size-6 aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-white"
            style={{ background: hex }}
            onClick={() => props.onChange(hex)}
          />
        ))}
      </div>
    </div>
  )
}

/** A swatch that opens the colour editor in a popover. */
export function ColorField(props: {
  value: string
  onChange: (hex: string) => void
  label: string
}) {
  return (
    <DialogTrigger>
      <Button className="btn gap-2 pl-1.5" aria-label={`${props.label}: ${props.value}`}>
        <span className="swatch size-6" style={{ background: props.value }} />
        <span className="font-mono text-[0.92em] uppercase">{props.value}</span>
      </Button>
      <Popover placement="bottom end" className="popover w-64 p-3">
        <Dialog aria-label={props.label} className="outline-none">
          <ColorEditor {...props} />
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}
