import { ChevronDown, Copy } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { GradientValue, Setting, SettingOf } from '../../shared/protocol'
import { type DeviceLayout, zoneName } from '../devices/registry'
import { useStore } from '../store/device-store'
import { gradientCss } from '../store/gradient'
import { ColorEditor } from '../widgets/color'
import { SettingRow } from '../widgets/fields'
import { GradientEditor } from '../widgets/gradient'

export function LightingPanel(props: { settings: Setting[]; layout: DeviceLayout }) {
  const { layout } = props
  const zones = props.settings.filter((s): s is SettingOf<'color'> => s.kind === 'color')
  const animated = props.settings.filter((s): s is SettingOf<'gradient'> => s.kind === 'gradient')
  const others = props.settings.filter((s) => s.kind !== 'color' && s.kind !== 'gradient')
  const draft = useStore((state) => state.draft)
  const selection = useStore((state) => state.selection)
  const select = useStore((state) => state.select)
  const setValues = useStore((state) => state.setValues)
  const app = useStore((state) => state.service.app)
  const setSettings = useStore((state) => state.setSettings)
  const following = app.settings.accentSync && app.accent.color !== null

  const picked = selection?.type === 'zones' ? selection.names : []
  // Only plain colour zones are painted together; an animated zone opens its own editor below.
  const selected = picked.filter((name) => zones.some((zone) => zone.name === name))
  const colors = selected.map((name) => String(draft[name] ?? '#000000'))
  const first = colors[0] ?? '#ff1800'
  const mixed = colors.some((color) => color !== first)
  const groups =
    layout.zoneGroups.length > 0
      ? layout.zoneGroups
      : zones.length > 1
        ? [{ id: 'all', label: 'All', zones: zones.map((zone) => zone.name) }]
        : []
  const sameSet = (names: string[]) =>
    names.length === selected.length && names.every((name) => selected.includes(name))
  const toggle = (name: string, additive: boolean) => {
    if (!additive) return select(sameSet([name]) ? null : { type: 'zones', names: [name] })
    const next = selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name]
    select(next.length > 0 ? { type: 'zones', names: next } : null)
  }
  const hasDefaultLighting = props.settings.some((setting) => setting.name === 'default_lighting')

  return (
    <div className="flex flex-col gap-4">
      {following && (
        <div className="card flex items-center gap-2.5 p-3">
          <span
            className="swatch size-5 shrink-0"
            style={{ background: app.accent.color ?? undefined }}
          />
          <p className="flex-1 text-muted text-xs">
            <span className="block text-ink text-sm">Colours follow KDE's accent colour</span>A
            colour you pick here lasts until the accent colour next changes.
          </p>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void setSettings({ accentSync: false })}
          >
            Turn off
          </button>
        </div>
      )}
      {zones.length > 0 && (
        <section className="card p-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h3 className="label">Light zones</h3>
            <div className="flex gap-1">
              {groups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  aria-pressed={sameSet(group.zones)}
                  className="btn btn-sm aria-pressed:border-accent aria-pressed:text-ink"
                  onClick={() =>
                    select(sameSet(group.zones) ? null : { type: 'zones', names: group.zones })
                  }
                >
                  {group.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {zones.map((zone) => {
              const color = String(draft[zone.name] ?? zone.default)
              const on = selected.includes(zone.name)
              return (
                <button
                  key={zone.name}
                  type="button"
                  aria-pressed={on}
                  title={zone.label}
                  className="flex flex-col items-center gap-1 rounded-lg border border-transparent px-1 py-1.5 hover:bg-hover aria-pressed:border-accent aria-pressed:bg-[#18222e]"
                  onClick={(event) =>
                    toggle(zone.name, event.shiftKey || event.metaKey || event.ctrlKey)
                  }
                >
                  <span className="swatch size-6" style={{ background: color }} />
                  <span className="w-full truncate text-center text-[11px] text-muted">
                    {zoneName(layout, zone.name, zone.label)}
                  </span>
                </button>
              )
            })}
          </div>
          <div className="mt-3 border-line border-t pt-3">
            {selected.length === 0 ? (
              <p className="py-3 text-center text-muted text-xs">
                Select a light here or on the picture to change its colour.
                <br />
                Hold Shift to select several.
              </p>
            ) : (
              <>
                <p className="mb-2 text-muted text-xs">
                  {selected.length === 1
                    ? zones.find((zone) => zone.name === selected[0])?.label
                    : `${selected.length} lights selected`}
                </p>
                <ColorEditor
                  label="Light colour"
                  value={first}
                  mixed={mixed}
                  onChange={(hex) =>
                    setValues(Object.fromEntries(selected.map((name) => [name, hex])))
                  }
                />
              </>
            )}
          </div>
        </section>
      )}

      {animated.length > 0 && (
        <section className="card overflow-hidden">
          {animated.map((setting) => (
            <AnimatedZone
              key={setting.name}
              setting={setting}
              title={zoneName(layout, setting.name, setting.label)}
              open={picked.includes(setting.name) || animated.length === 1}
              collapsible={animated.length > 1}
              others={animated.filter((other) => other.name !== setting.name).map((o) => o.name)}
            />
          ))}
        </section>
      )}

      {others.length > 0 && (
        <section className="card px-3.5">
          {others.map((setting) => (
            <SettingRow key={setting.name} setting={setting} />
          ))}
        </section>
      )}

      {hasDefaultLighting && zones.length > 0 && (
        <p className="text-faint text-xs">
          This mouse does not keep colours in its own memory. After it is unplugged or the computer
          restarts, it shows its default lighting until colours are sent again. Turn on “Restore
          lighting when the mouse connects” in the Profile menu to have that done for you.
        </p>
      )}
    </div>
  )
}

/** One animated light zone: a row that opens into its editor. */
function AnimatedZone(props: {
  setting: SettingOf<'gradient'>
  title: string
  open: boolean
  collapsible: boolean
  /** The other animated zones of this mouse, for "use on all". */
  others: string[]
}) {
  const { setting, open } = props
  const value = useStore((state) => (state.draft[setting.name] ?? setting.default) as GradientValue)
  const error = useStore((state) => state.errors[setting.name])
  const select = useStore((state) => state.select)
  const setValue = useStore((state) => state.setValue)
  const setValues = useStore((state) => state.setValues)
  const row = useRef<HTMLDivElement>(null)

  // Picked on the drawing: bring its editor into view.
  useEffect(() => {
    if (open && props.collapsible) row.current?.scrollIntoView({ block: 'nearest' })
  }, [open, props.collapsible])

  return (
    <div ref={row} className="border-line border-b last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        disabled={!props.collapsible}
        className="flex w-full items-center gap-3 px-3.5 py-3 text-left enabled:hover:bg-hover"
        onClick={() => select(open ? null : { type: 'zones', names: [setting.name] })}
      >
        <span className="flex-1 font-medium">{props.title}</span>
        <span className="text-muted text-xs">
          {value.kind === 'solid' ? 'Solid' : `${value.stops.length} stops`}
        </span>
        <span className="swatch h-5 w-16" style={{ background: gradientCss(value) }} />
        {props.collapsible && (
          <ChevronDown
            size={15}
            className={`text-faint transition-transform ${open ? 'rotate-180' : ''}`}
          />
        )}
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-3.5 pb-4">
          <GradientEditor
            setting={setting}
            value={value}
            onChange={(next) => setValue(setting.name, next)}
          />
          {props.others.length > 0 && (
            <button
              type="button"
              className="btn btn-sm self-start"
              onClick={() =>
                setValues(Object.fromEntries(props.others.map((name) => [name, value])))
              }
            >
              <Copy size={13} /> Use on all {props.others.length + 1} zones
            </button>
          )}
          {error && (
            <p role="alert" className="text-danger text-xs">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
