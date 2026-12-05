/** One editor per kind of setting, plus the row that frames it. */
import { Minus, Plus, Zap } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Radio, RadioGroup, Slider, SliderThumb, SliderTrack, Switch } from 'react-aria-components'
import type { DpiXy, GradientValue, Setting, SettingOf, SettingValue } from '../../shared/protocol'
import { useStore } from '../store/device-store'
import { sameValue, snap } from '../store/logic'
import { ColorField } from './color'
import { cleanDescription } from './describe'
import { GradientEditor } from './gradient'

type Limits = { min: number; max: number; step: number; allowed?: number[] | undefined }

export function prettyOption(option: string) {
  if (/^\d/.test(option)) return option
  return option.charAt(0).toUpperCase() + option.slice(1).replaceAll('_', ' ')
}

export function NumInput(props: {
  value: number
  onChange: (value: number) => void
  limits: Limits
  label: string
  className?: string
}) {
  const [text, setText] = useState(String(props.value))
  useEffect(() => setText(String(props.value)), [props.value])
  const commit = () => {
    const parsed = Number(text)
    if (text.trim() === '' || !Number.isFinite(parsed)) return setText(String(props.value))
    const next = snap(parsed, props.limits)
    setText(String(next))
    if (next !== props.value) props.onChange(next)
  }
  return (
    <input
      aria-label={props.label}
      inputMode="numeric"
      className={`field text-right ${props.className ?? 'w-20'}`}
      value={text}
      onChange={(event) => setText(event.target.value.replace(/[^\d.-]/g, ''))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
        const step = props.limits.step || 1
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const direction = event.key === 'ArrowUp' ? 1 : -1
          props.onChange(snap(props.value + direction * step, props.limits))
        }
      }}
    />
  )
}

const LOG_STEPS = 1000

function NumberSlider(props: {
  value: number
  onChange: (value: number) => void
  limits: Limits
  label: string
  /** Spread the low end out: useful for DPI, where 400→800 matters more than 16000→16400. */
  log?: boolean
}) {
  const { min, max } = props.limits
  const clamped = Math.min(max, Math.max(min, props.value))
  const log = props.log && min > 0 && max > min
  const lo = Math.log(Math.max(1, min))
  const span = Math.log(Math.max(2, max)) - lo
  return (
    <Slider
      aria-label={props.label}
      className="min-w-0 flex-1"
      minValue={log ? 0 : min}
      maxValue={log ? LOG_STEPS : max}
      step={log || props.limits.allowed ? 1 : props.limits.step || 1}
      value={log ? Math.round(((Math.log(clamped) - lo) / span) * LOG_STEPS) : clamped}
      onChange={(position) => {
        const raw = log ? Math.exp(lo + (position / LOG_STEPS) * span) : position
        const next = snap(raw, props.limits)
        if (next !== props.value) props.onChange(next)
      }}
    >
      <SliderTrack className="slider-track">
        {({ state }) => (
          <>
            <div
              className="absolute top-[calc(50%-2px)] h-1 rounded bg-accent/70"
              style={{ width: `${state.getThumbPercent(0) * 100}%` }}
            />
            <SliderThumb className="slider-thumb" />
          </>
        )}
      </SliderTrack>
    </Slider>
  )
}

export function ChoiceField(props: {
  setting: SettingOf<'choice'>
  value: string
  onChange: (value: string) => void
}) {
  const { options } = props.setting
  if (options.length > 7) {
    return (
      <select
        aria-label={props.setting.label}
        className="field"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {prettyOption(option)}
          </option>
        ))}
      </select>
    )
  }
  return (
    <RadioGroup
      aria-label={props.setting.label}
      orientation="horizontal"
      className="seg"
      value={props.value}
      onChange={props.onChange}
    >
      {options.map((option) => (
        <Radio key={option} value={option} className="seg-item">
          {prettyOption(option)}
        </Radio>
      ))}
    </RadioGroup>
  )
}

export function RangeField(props: {
  setting: SettingOf<'range'>
  value: number
  onChange: (value: number) => void
}) {
  return (
    <div className="flex w-full items-center gap-3">
      <NumberSlider
        label={props.setting.label}
        value={props.value}
        onChange={props.onChange}
        limits={props.setting}
      />
      <NumInput
        label={`${props.setting.label} (number)`}
        value={props.value}
        onChange={props.onChange}
        limits={props.setting}
      />
    </div>
  )
}

/** Sensitivity presets: the steps the DPI button cycles through, in order. */
export function DpiPresets(props: {
  setting: SettingOf<'dpi'> | SettingOf<'dpi_xy'>
  value: number[] | DpiXy[]
  onChange: (value: number[] | DpiXy[]) => void
}) {
  const { setting } = props
  const split = setting.kind === 'dpi_xy'
  const rows = props.value.map((item) => (typeof item === 'number' ? { x: item, y: item } : item))
  const emit = (next: DpiXy[]) => props.onChange(split ? next : next.map((row) => row.x))
  const setRow = (index: number, patch: Partial<DpiXy>) =>
    emit(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  const last = rows.at(-1) ?? { x: setting.min, y: setting.min }

  return (
    <div className="flex w-full flex-col gap-2">
      <DpiScale rows={rows} min={setting.min} max={setting.max} />
      {rows.map((row, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: presets are identified by position
        <div key={index} className="flex items-center gap-2.5">
          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-raised text-xs font-semibold text-muted">
            {index + 1}
          </span>
          <NumberSlider
            label={`Preset ${index + 1}`}
            log
            value={row.x}
            limits={setting}
            onChange={(x) => setRow(index, row.x === row.y || !split ? { x, y: x } : { x })}
          />
          <NumInput
            label={`Preset ${index + 1}${split ? ' horizontal' : ''} DPI`}
            value={row.x}
            limits={setting}
            onChange={(x) => setRow(index, split ? { x } : { x, y: x })}
          />
          {split && (
            <>
              <span className="text-faint text-xs">×</span>
              <NumInput
                label={`Preset ${index + 1} vertical DPI`}
                value={row.y}
                limits={setting}
                onChange={(y) => setRow(index, { y })}
              />
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm w-7 px-0"
            aria-label={`Remove preset ${index + 1}`}
            disabled={rows.length <= 1}
            onClick={() => emit(rows.filter((_, at) => at !== index))}
          >
            <Minus size={14} />
          </button>
        </div>
      ))}
      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          className="btn btn-sm"
          disabled={rows.length >= setting.maxPresets}
          onClick={() => {
            const next = snap(Math.min(setting.max, last.x * 2), setting)
            emit([
              ...rows,
              { x: next, y: split ? snap(Math.min(setting.max, last.y * 2), setting) : next },
            ])
          }}
        >
          <Plus size={14} /> Add preset
        </button>
        <span className="text-faint text-xs">
          {rows.length} of {setting.maxPresets} · {setting.min}–{setting.max} DPI
        </span>
      </div>
    </div>
  )
}

/** A log-scaled strip that shows where the presets sit across the sensor's range. */
function DpiScale(props: { rows: DpiXy[]; min: number; max: number }) {
  const lo = Math.log(Math.max(1, props.min))
  const hi = Math.log(Math.max(2, props.max))
  const at = (value: number) => ((Math.log(Math.max(1, value)) - lo) / (hi - lo || 1)) * 100
  return (
    <div className="relative mb-1 h-9 rounded-lg border border-line bg-canvas" aria-hidden="true">
      {props.rows.map((row, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: presets are identified by position
          key={index}
          className="absolute top-1 bottom-1 flex -translate-x-1/2 flex-col items-center justify-between"
          style={{ left: `${4 + at(row.x) * 0.92}%` }}
        >
          <span className="text-[10px] font-semibold leading-none text-muted">{index + 1}</span>
          <span className="h-3.5 w-0.5 rounded bg-accent" />
        </div>
      ))}
    </div>
  )
}

export function ReactiveColorField(props: {
  setting: SettingOf<'reactive_color'>
  value: string | null
  onChange: (value: string | null) => void
}) {
  const [last, setLast] = useState(props.value ?? props.setting.default ?? '#ffffff')
  useEffect(() => {
    if (props.value) setLast(props.value)
  }, [props.value])
  return (
    <div className="flex items-center gap-3">
      <Switch
        aria-label={`${props.setting.label} on`}
        isSelected={props.value !== null}
        onChange={(on) => props.onChange(on ? last : null)}
        className="group flex items-center"
      >
        <span className="flex h-5 w-9 items-center rounded-full bg-line-strong px-0.5 transition-colors group-data-[selected]:bg-accent">
          <span className="size-4 rounded-full bg-ink transition-transform group-data-[selected]:translate-x-4 group-data-[selected]:bg-accent-ink" />
        </span>
      </Switch>
      {props.value !== null ? (
        <ColorField label={props.setting.label} value={props.value} onChange={props.onChange} />
      ) : (
        <span className="text-faint">Off</span>
      )}
    </div>
  )
}

export function RawField(props: {
  setting: Setting
  value: SettingValue | undefined
  onChange: (value: string) => void
}) {
  const text = typeof props.value === 'string' ? props.value : JSON.stringify(props.value ?? '')
  return (
    <input
      aria-label={props.setting.label}
      className="field w-full font-mono"
      spellCheck={false}
      placeholder={`Value for ${props.setting.cli.at(-1) ?? props.setting.name}, in rivalcfg's syntax`}
      value={text}
      onChange={(event) => props.onChange(event.target.value)}
    />
  )
}

/** The editor for one setting, bound to the store. Button maps have their own panel. */
export function SettingEditor(props: { setting: Setting }) {
  const { setting } = props
  const value = useStore((state) => state.draft[setting.name])
  const setValue = useStore((state) => state.setValue)
  const runAction = useStore((state) => state.runAction)
  const change = (next: SettingValue) => setValue(setting.name, next)

  switch (setting.kind) {
    case 'choice':
      return (
        <ChoiceField setting={setting} value={String(value ?? setting.default)} onChange={change} />
      )
    case 'range':
      return (
        <RangeField setting={setting} value={Number(value ?? setting.default)} onChange={change} />
      )
    case 'dpi':
    case 'dpi_xy':
      return (
        <DpiPresets
          setting={setting}
          value={(value ?? setting.default) as number[] | DpiXy[]}
          onChange={change}
        />
      )
    case 'color':
      return (
        <ColorField
          label={setting.label}
          value={String(value ?? setting.default)}
          onChange={change}
        />
      )
    case 'reactive_color':
      return (
        <ReactiveColorField
          setting={setting}
          value={(value === undefined ? setting.default : value) as string | null}
          onChange={change}
        />
      )
    case 'gradient':
      return (
        <GradientEditor
          setting={setting}
          value={(value ?? setting.default) as GradientValue}
          onChange={change}
        />
      )
    case 'action':
      return (
        <button type="button" className="btn" onClick={() => void runAction(setting.name)}>
          <Zap size={14} /> Run now
        </button>
      )
    case 'buttons':
      return null
    default:
      return <RawField setting={setting} value={value} onChange={change} />
  }
}

const STACKED: ReadonlySet<Setting['kind']> = new Set(['dpi', 'dpi_xy', 'gradient', 'range', 'raw'])

/** Label, explanation, editor, and any error rivalcfg reported for the setting. */
export function SettingRow(props: { setting: Setting; title?: string; children?: ReactNode }) {
  const { setting } = props
  const error = useStore((state) => state.errors[setting.name])
  const changed = useStore(
    (state) =>
      setting.kind !== 'action' && !sameValue(state.draft[setting.name], state.saved[setting.name]),
  )
  const stacked = STACKED.has(setting.kind)
  return (
    <div className="border-line border-b py-3.5 last:border-b-0">
      <div
        className={
          stacked
            ? 'flex flex-col gap-2.5'
            : 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2'
        }
      >
        <div className="min-w-40 flex-1">
          <div className="flex items-center gap-2 font-medium">
            {props.title ?? cleanLabel(setting.label)}
            {changed && (
              <span
                className="size-1.5 rounded-full bg-warn"
                title="Changed, not saved to the mouse"
              />
            )}
          </div>
          <div className="text-muted text-xs">
            {cleanDescription(setting.description, props.title ?? setting.label)}
          </div>
        </div>
        <div className={stacked ? '' : 'shrink-0'}>
          {props.children ?? <SettingEditor setting={setting} />}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-danger text-xs">
          {error}
        </p>
      )}
    </div>
  )
}

export function cleanLabel(label: string) {
  const text = label.trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}
