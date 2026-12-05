import { Keyboard, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Radio, RadioGroup } from 'react-aria-components'
import type { ButtonsSettingInfo, ButtonsValue, Hello } from '../../shared/protocol'
import { hidUsageOf } from '../devices/keycodes'
import { buttonName, type DeviceLayout, describeAction } from '../devices/registry'
import { useStore } from '../store/device-store'
import { hasLeftClick } from '../store/logic'

type Mode = 'mouse' | 'key' | 'media' | 'special'

function modeOf(action: string, setting: ButtonsSettingInfo, hello: Hello): Mode {
  if (setting.special.includes(action)) return 'special'
  if (hello.keys.multimedia.some((key) => key.id === action)) return 'media'
  if (setting.buttons.some((button) => button.id === action)) return 'mouse'
  return 'key'
}

function KeyCapture(props: { hello: Hello; layout: string; onKey: (id: string) => void }) {
  const [listening, setListening] = useState(false)
  const [missed, setMissed] = useState<string | null>(null)

  useEffect(() => {
    if (!listening) return
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      const usage = hidUsageOf(event.code)
      const key = props.hello.keys.layouts[props.layout]?.find((item) => item.code === usage)
      if (key) {
        props.onKey(key.id)
        setMissed(null)
      } else {
        setMissed(event.key.length === 1 ? event.key.toUpperCase() : event.key)
      }
      setListening(false)
    }
    const stop = () => setListening(false)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', stop)
    }
  }, [listening, props])

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        className={`btn ${listening ? 'border-accent text-accent' : ''}`}
        onClick={() => setListening((on) => !on)}
      >
        <Keyboard size={15} /> {listening ? 'Press a key…' : 'Press a key to assign'}
      </button>
      {missed && (
        <p className="text-warn text-xs">
          This mouse cannot send “{missed}”. Pick a key from the list.
        </p>
      )}
    </div>
  )
}

function ActionPicker(props: {
  setting: ButtonsSettingInfo
  hello: Hello
  layout: DeviceLayout
  value: ButtonsValue
  buttonId: string
  onChange: (action: string) => void
}) {
  const { setting, hello, value } = props
  const action = value.map[props.buttonId] ?? ''
  const [mode, setMode] = useState<Mode>(() => modeOf(action, setting, hello))
  useEffect(() => setMode(modeOf(action, setting, hello)), [action, setting, hello])

  const targets = setting.buttons.filter((button) => button.targetable)
  const keys = hello.keys.layouts[value.layout] ?? []
  const media = setting.multimedia ? hello.keys.multimedia : []
  const modes: [Mode, string][] = [
    ['mouse', 'Mouse'],
    ['key', 'Keyboard'],
    ...(media.length > 0 ? ([['media', 'Media']] as [Mode, string][]) : []),
    ...(setting.special.length > 0 ? ([['special', 'Special']] as [Mode, string][]) : []),
  ]

  return (
    <div className="flex flex-col gap-3 pt-3">
      <RadioGroup
        aria-label="Kind of action"
        orientation="horizontal"
        className="seg self-start"
        value={mode}
        onChange={(next) => setMode(next as Mode)}
      >
        {modes.map(([id, label]) => (
          <Radio key={id} value={id} className="seg-item">
            {label}
          </Radio>
        ))}
      </RadioGroup>

      {mode === 'mouse' && (
        <div className="grid grid-cols-2 gap-1.5">
          {targets.map((button) => (
            <Choice
              key={button.id}
              selected={action === button.id}
              onSelect={() => props.onChange(button.id)}
            >
              {describeAction(button.id, hello, value.layout)}
            </Choice>
          ))}
        </div>
      )}
      {mode === 'key' && (
        <div className="flex flex-col gap-2">
          <KeyCapture hello={hello} layout={value.layout} onKey={props.onChange} />
          <label className="flex items-center gap-2 text-muted text-xs">
            or choose
            <select
              className="field flex-1 text-[13px] text-ink"
              aria-label="Keyboard key"
              value={keys.some((key) => key.id === action) ? action : ''}
              onChange={(event) => event.target.value && props.onChange(event.target.value)}
            >
              <option value="">Select a key…</option>
              {keys.map((key) => (
                <option key={key.id} value={key.id}>
                  {key.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {mode === 'media' && (
        <div className="grid grid-cols-2 gap-1.5">
          {media.map((key) => (
            <Choice
              key={key.id}
              selected={action === key.id}
              onSelect={() => props.onChange(key.id)}
            >
              {key.label}
            </Choice>
          ))}
        </div>
      )}
      {mode === 'special' && (
        <div className="grid grid-cols-2 gap-1.5">
          {setting.special.map((id) => (
            <Choice key={id} selected={action === id} onSelect={() => props.onChange(id)}>
              {describeAction(id, hello, value.layout)}
            </Choice>
          ))}
        </div>
      )}
    </div>
  )
}

function Choice(props: { selected: boolean; onSelect: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={props.selected}
      className="btn justify-start aria-pressed:border-accent aria-pressed:bg-[#18222e] aria-pressed:text-ink"
      onClick={props.onSelect}
    >
      {props.children}
    </button>
  )
}

export function ButtonsPanel(props: {
  setting: ButtonsSettingInfo
  hello: Hello
  layout: DeviceLayout
}) {
  const { setting, hello, layout } = props
  const value =
    useStore((state) => state.draft[setting.name] as ButtonsValue | undefined) ?? setting.default
  const saved = useStore((state) => state.saved[setting.name] as ButtonsValue | undefined)
  const error = useStore((state) => state.errors[setting.name])
  const selection = useStore((state) => state.selection)
  const select = useStore((state) => state.select)
  const setValue = useStore((state) => state.setValue)
  const selectedId = selection?.type === 'button' ? selection.id : null

  const assign = (buttonId: string, action: string) =>
    setValue(setting.name, { ...value, map: { ...value.map, [buttonId]: action } })
  const lost = !hasLeftClick(value)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted text-xs">
        Pick a button here or on the picture. Changes to buttons reach the mouse when you apply or
        save them, never while you are still choosing.
      </p>
      {lost && (
        <p
          role="alert"
          className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-warn text-xs"
        >
          No button is set to left click. You would have to use the keyboard to fix it afterwards.
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger text-xs">
          {error}
        </p>
      )}
      <ul className="card divide-y divide-line overflow-hidden">
        {setting.buttons.map((button) => {
          const action = value.map[button.id] ?? button.default
          const open = selectedId === button.id
          const changed = saved !== undefined && (saved.map[button.id] ?? button.default) !== action
          return (
            <li key={button.id} className={open ? 'bg-raised' : ''}>
              <button
                type="button"
                aria-expanded={open}
                className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-hover"
                onClick={() => select(open ? null : { type: 'button', id: button.id })}
              >
                <span className="w-9 shrink-0 font-mono text-faint text-xs">
                  {button.id
                    .replace(/^button/, 'B')
                    .replace(/^scroll(up|down)$/, (_, d) => (d === 'up' ? 'S↑' : 'S↓'))}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted">
                  {buttonName(layout, button.id, button.label)}
                </span>
                {changed && (
                  <span className="size-1.5 rounded-full bg-warn" title="Changed, not saved" />
                )}
                <span className="font-medium">{describeAction(action, hello, value.layout)}</span>
              </button>
              {open && (
                <div className="border-line border-t px-3.5 pb-3.5">
                  <ActionPicker
                    setting={setting}
                    hello={hello}
                    layout={layout}
                    value={value}
                    buttonId={button.id}
                    onChange={(next) => assign(button.id, next)}
                  />
                  {action !== button.default && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm mt-3 px-0"
                      onClick={() => assign(button.id, button.default)}
                    >
                      <RotateCcw size={13} /> Back to default (
                      {describeAction(button.default, hello, value.layout)})
                    </button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
