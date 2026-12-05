import { useEffect, useMemo, useState } from 'react'
import type { ButtonsValue, Description, GradientValue, Hello } from '../../shared/protocol'
import { MouseStage } from '../devices/MouseDrawing'
import {
  buttonName,
  describeAction,
  layoutFor,
  type StageProps,
  zoneName,
} from '../devices/registry'
import { useStore } from '../store/device-store'
import { colorNow } from '../store/gradient'

const DARK = '#262b35'

function ledState(color: string, brightness: number) {
  if (color === '#000000' || brightness <= 0) return { color: DARK, glow: 0 }
  return { color, glow: 0.3 + 0.7 * brightness }
}

export function DeviceStage(props: { description: Description; hello: Hello }) {
  const { description, hello } = props
  const layout = layoutFor(description.device.family)
  const draft = useStore((state) => state.draft)
  const selection = useStore((state) => state.selection)
  const select = useStore((state) => state.select)
  const setTab = useStore((state) => state.setTab)

  const buttons = description.settings.find((setting) => setting.kind === 'buttons')
  const mapping = buttons
    ? ((draft[buttons.name] as ButtonsValue | undefined) ?? buttons.default)
    : null

  // Animated zones play on the drawing too: a slow clock while any zone loops.
  const animating = description.settings.some(
    (setting) =>
      setting.kind === 'gradient' &&
      ((draft[setting.name] ?? setting.default) as GradientValue).kind === 'gradient',
  )
  const [clock, setClock] = useState(0)
  useEffect(() => {
    if (!animating || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = performance.now()
    const timer = setInterval(() => setClock(performance.now() - start), 80)
    return () => clearInterval(timer)
  }, [animating])

  const stage: StageProps = useMemo(() => {
    const level = Number(draft.led_brightness ?? 100)
    const brightness = Number.isFinite(level) ? Math.min(1, level / 100) : 1
    const zones: StageProps['zones'] = {}
    for (const setting of description.settings) {
      const value = draft[setting.name]
      if (setting.kind === 'color')
        zones[setting.name] = ledState(String(value ?? setting.default), brightness)
      if (setting.kind === 'gradient') {
        const gradient = (value ?? setting.default) as GradientValue
        zones[setting.name] = ledState(colorNow(gradient, clock), brightness)
      }
    }
    const actions: Record<string, string> = {}
    if (buttons && mapping) {
      for (const button of buttons.buttons) {
        actions[button.id] = describeAction(
          mapping.map[button.id] ?? button.default,
          hello,
          mapping.layout,
        )
      }
    }
    return {
      zones,
      actions,
      selectedZones: selection?.type === 'zones' ? selection.names : [],
      selectedButton: selection?.type === 'button' ? selection.id : null,
      // Both read the selection at click time, so quick successive clicks never use a stale one.
      onZone: (name, additive) => {
        const now = useStore.getState().selection
        const current = now?.type === 'zones' ? now.names : []
        const next = additive
          ? current.includes(name)
            ? current.filter((item) => item !== name)
            : [...current, name]
          : current.length === 1 && current[0] === name
            ? []
            : [name]
        select(next.length > 0 ? { type: 'zones', names: next } : null)
        setTab('lighting')
      },
      onButton: (id) => {
        const now = useStore.getState().selection
        select(now?.type === 'button' && now.id === id ? null : { type: 'button', id })
        setTab('buttons')
      },
    }
  }, [description, draft, selection, hello, buttons, mapping, select, setTab, clock])

  if (layout.Stage) {
    return (
      <div className="stage-bg flex size-full items-center justify-center p-4">
        <layout.Stage {...stage} />
      </div>
    )
  }

  if (layout.drawing) {
    return (
      <div className="stage-bg flex size-full items-center justify-center p-4">
        <MouseStage {...stage} drawing={layout.drawing} />
      </div>
    )
  }

  // No drawing for this family yet: the same information as a plain overview.
  const zoneSettings = description.settings.filter(
    (s) => s.kind === 'color' || s.kind === 'gradient',
  )
  return (
    <div className="stage-bg flex size-full flex-col items-center justify-center gap-7 overflow-auto p-8">
      <svg viewBox="0 0 200 280" className="h-56" role="img" aria-label="A mouse">
        <path
          d="M100 10C55 10 34 40 32 90c-2 50-2 60 0 95 3 50 30 85 68 85s65-35 68-85c2-35 2-45 0-95-2-50-23-80-68-80Z"
          fill="#161a21"
          stroke="#3a4252"
          strokeWidth={2}
        />
        <path d="M100 12v96M34 112q66 14 132 0" fill="none" stroke="#2c323e" strokeWidth={2} />
        <rect
          x={91}
          y={42}
          width={18}
          height={44}
          rx={9}
          fill="#1d222b"
          stroke="#465064"
          strokeWidth={1.5}
        />
      </svg>
      {zoneSettings.length > 0 && (
        <div className="flex max-w-xl flex-wrap justify-center gap-2">
          {zoneSettings.map((setting) => {
            const state = stage.zones[setting.name]
            const on = stage.selectedZones.includes(setting.name)
            return (
              <button
                key={setting.name}
                type="button"
                aria-pressed={on}
                className="btn gap-2 pl-2 aria-pressed:border-accent"
                onClick={(event) =>
                  setting.kind === 'color'
                    ? stage.onZone(setting.name, event.shiftKey)
                    : setTab('lighting')
                }
              >
                <span
                  className="swatch size-4 rounded-full"
                  style={{
                    background: state?.color,
                    boxShadow: state?.glow ? `0 0 ${14 * state.glow}px ${state.color}` : undefined,
                  }}
                />
                {zoneName(layout, setting.name, setting.label)}
              </button>
            )
          })}
        </div>
      )}
      {buttons && (
        <div className="grid max-w-xl grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
          {buttons.buttons.map((button) => (
            <button
              key={button.id}
              type="button"
              className="flex justify-between gap-3 rounded px-1.5 py-1 text-left hover:bg-hover"
              onClick={() => stage.onButton(button.id)}
            >
              <span className="text-muted">{buttonName(layout, button.id, button.label)}</span>
              <span className="font-medium">{stage.actions[button.id]}</span>
            </button>
          ))}
        </div>
      )}
      <p className="text-faint text-xs">
        There is no drawing of this mouse yet. Every setting still works from the panel on the
        right.
      </p>
    </div>
  )
}
