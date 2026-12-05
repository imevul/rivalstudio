import { ArrowLeftRight, Minus, Plus, StretchHorizontal } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { Radio, RadioGroup } from 'react-aria-components'
import type { GradientValue, SettingOf } from '../../shared/protocol'
import {
  type Animated,
  colorNow,
  gradientCss,
  PRESETS,
  reversed,
  type Stop,
  sortedStops,
  spreadEvenly,
  withStop,
} from '../store/gradient'
import { ColorEditor, ColorField } from './color'
import { NumInput } from './fields'

const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** A dot that plays the loop at its real speed. */
function LivePreview(props: { value: GradientValue }) {
  const dot = useRef<HTMLSpanElement>(null)
  const value = useRef(props.value)
  value.current = props.value
  useEffect(() => {
    if (reducedMotion()) {
      if (dot.current) dot.current.style.background = colorNow(value.current, 0)
      return
    }
    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const color = colorNow(value.current, now - start)
      if (dot.current) {
        dot.current.style.background = color
        dot.current.style.boxShadow = `0 0 14px ${color}`
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <span ref={dot} className="swatch size-6 shrink-0 rounded-full" title="Preview at real speed" />
  )
}

/** The loop as a bar with a handle for each colour stop. */
function StopTrack(props: {
  value: Animated
  selected: number
  canAdd: boolean
  onSelect: (index: number) => void
  onChange: (stops: Stop[], selected: number) => void
}) {
  const { value, selected } = props
  const track = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  const percentAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect()
    if (!box || box.width === 0) return 0
    return Math.round(Math.min(100, Math.max(0, ((clientX - box.left) / box.width) * 100)))
  }
  const move = (index: number, pos: number) => {
    const next = value.stops.map((stop, at) => (at === index ? { ...stop, pos } : stop))
    props.onChange(next, index)
  }
  const add = (event: PointerEvent) => {
    if (!props.canAdd || event.target !== event.currentTarget) return
    const pos = percentAt(event.clientX)
    const next = withStop(value.stops, pos)
    props.onChange(
      next,
      next.findIndex((stop) => stop.pos === pos),
    )
  }
  const onKey = (index: number) => (event: KeyboardEvent) => {
    const stop = value.stops[index]
    if (!stop) return
    const step = event.shiftKey ? 10 : 1
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const delta = event.key === 'ArrowLeft' ? -step : step
      move(index, Math.min(100, Math.max(0, stop.pos + delta)))
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && value.stops.length > 1) {
      event.preventDefault()
      props.onChange(
        value.stops.filter((_, at) => at !== index),
        Math.max(0, index - 1),
      )
    }
  }

  return (
    <div className="px-2 pt-1 pb-5">
      <div
        ref={track}
        className={`relative h-7 rounded-md shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)] ${props.canAdd ? 'cursor-copy' : ''}`}
        style={{ background: gradientCss(value) }}
        title={props.canAdd ? 'Click to add a colour stop' : undefined}
        onPointerDown={add}
      >
        {value.stops.map((stop, index) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: stops have no identity but their place in the list
            key={index}
            type="button"
            role="slider"
            aria-label={`Colour stop ${index + 1}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={stop.pos}
            aria-valuetext={`${stop.color} at ${stop.pos}%`}
            data-stop={index}
            className={`-translate-x-1/2 absolute top-full mt-0.5 size-4 cursor-grab touch-none rounded-full border-2 ${
              index === selected ? 'z-10 scale-125 border-white' : 'border-line-strong'
            }`}
            style={{ left: `${stop.pos}%`, background: stop.color }}
            onFocus={() => props.onSelect(index)}
            onKeyDown={onKey(index)}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              dragging.current = true
              props.onSelect(index)
            }}
            onPointerMove={(event) => {
              if (!dragging.current) return
              const pos = percentAt(event.clientX)
              if (pos !== stop.pos) move(index, pos)
            }}
            onPointerUp={() => {
              dragging.current = false
            }}
            onPointerCancel={() => {
              dragging.current = false
            }}
          />
        ))}
      </div>
    </div>
  )
}

/** Editor for an animated light zone: one colour, or colours that loop. */
export function GradientEditor(props: {
  setting: SettingOf<'gradient'>
  value: GradientValue
  onChange: (value: GradientValue) => void
}) {
  const { value, setting } = props
  const [picked, setPicked] = useState(0)
  const selected = value.kind === 'gradient' ? Math.min(picked, value.stops.length - 1) : 0

  const toAnimated = (): GradientValue =>
    value.kind === 'gradient'
      ? value
      : setting.default.kind === 'gradient'
        ? setting.default
        : {
            kind: 'gradient',
            duration: 3000,
            stops: [
              { pos: 0, color: value.color },
              { pos: 50, color: '#000000' },
            ],
          }
  const toSolid = (): GradientValue => ({
    kind: 'solid',
    color: value.kind === 'solid' ? value.color : (sortedStops(value.stops)[0]?.color ?? '#ff1800'),
  })

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex items-center gap-3">
        <RadioGroup
          aria-label={`${setting.label}: mode`}
          orientation="horizontal"
          className="seg"
          value={value.kind}
          onChange={(kind) => props.onChange(kind === 'solid' ? toSolid() : toAnimated())}
        >
          <Radio value="solid" className="seg-item">
            Solid
          </Radio>
          <Radio value="gradient" className="seg-item">
            Animated
          </Radio>
        </RadioGroup>
        <span className="flex-1" />
        <LivePreview value={value} />
      </div>

      {value.kind === 'solid' ? (
        <ColorField
          label={setting.label}
          value={value.color}
          onChange={(color) => props.onChange({ kind: 'solid', color })}
        />
      ) : (
        <Loop
          value={value}
          selected={selected}
          maxStops={setting.maxStops}
          onSelect={setPicked}
          onChange={(next, select) => {
            props.onChange(next)
            if (select !== undefined) setPicked(select)
          }}
        />
      )}
    </div>
  )
}

function Loop(props: {
  value: Animated
  selected: number
  maxStops: number
  onSelect: (index: number) => void
  onChange: (value: Animated, select?: number) => void
}) {
  const { value, selected } = props
  const stop = value.stops[selected]
  const canAdd = value.stops.length < props.maxStops
  const setStops = (stops: Stop[], select?: number) => props.onChange({ ...value, stops }, select)
  const seconds = Math.round(value.duration / 100) / 10

  return (
    <>
      <StopTrack
        value={value}
        selected={selected}
        canAdd={canAdd}
        onSelect={props.onSelect}
        onChange={setStops}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className="btn btn-sm"
          disabled={!canAdd}
          title={canAdd ? 'Add a colour stop' : `At most ${props.maxStops} stops`}
          onClick={() => {
            // Into the widest gap, so the new stop is easy to see and grab.
            const ordered = sortedStops(value.stops)
            let pos = 50
            let widest = -1
            ordered.forEach((item, index) => {
              const end = ordered[index + 1]?.pos ?? 100
              if (end - item.pos > widest) {
                widest = end - item.pos
                pos = Math.round(item.pos + (end - item.pos) / 2)
              }
            })
            const next = withStop(value.stops, pos)
            setStops(
              next,
              next.findIndex((item) => item.pos === pos),
            )
          }}
        >
          <Plus size={13} /> Stop
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={value.stops.length <= 1}
          aria-label="Remove the selected stop"
          title="Remove the selected stop"
          onClick={() =>
            setStops(
              value.stops.filter((_, at) => at !== selected),
              Math.max(0, selected - 1),
            )
          }
        >
          <Minus size={13} />
        </button>
        <button
          type="button"
          className="btn btn-sm"
          title="Space the stops equally"
          onClick={() => setStops(spreadEvenly(value.stops), 0)}
        >
          <StretchHorizontal size={13} /> Even
        </button>
        <button
          type="button"
          className="btn btn-sm"
          title="Play the loop backwards"
          onClick={() => setStops(reversed(value.stops), 0)}
        >
          <ArrowLeftRight size={13} /> Reverse
        </button>
        <span className="ml-auto text-faint text-xs">
          {value.stops.length} of {props.maxStops}
        </span>
      </div>

      {stop && (
        <div className="flex flex-col gap-2 rounded-lg border border-line bg-canvas/60 p-3">
          <div className="flex items-center gap-2 text-muted text-xs">
            <span>Stop {selected + 1} at</span>
            <NumInput
              label="Position of the selected stop in percent"
              className="w-16"
              value={stop.pos}
              limits={{ min: 0, max: 100, step: 1 }}
              onChange={(pos) =>
                setStops(value.stops.map((item, at) => (at === selected ? { ...item, pos } : item)))
              }
            />
            <span>% of the loop</span>
          </div>
          <ColorEditor
            label={`Stop ${selected + 1} colour`}
            value={stop.color}
            onChange={(color) =>
              setStops(value.stops.map((item, at) => (at === selected ? { ...item, color } : item)))
            }
          />
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="text-muted text-xs">One loop takes</span>
        <NumInput
          label="Loop duration in seconds"
          className="w-16"
          value={seconds}
          limits={{ min: 0.1, max: 30, step: 0.1 }}
          onChange={(next) => props.onChange({ ...value, duration: Math.round(next * 1000) })}
        />
        <span className="text-muted text-xs">seconds</span>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="label">Start from</span>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.filter((preset) => preset.stops.length <= props.maxStops).map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="btn btn-sm gap-2 pl-1.5"
              onClick={() =>
                props.onChange(
                  { kind: 'gradient', duration: preset.duration, stops: preset.stops },
                  0,
                )
              }
            >
              <span
                className="swatch h-4 w-7"
                style={{
                  background: gradientCss({ kind: 'gradient', duration: 1, stops: preset.stops }),
                }}
              />
              {preset.label}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
