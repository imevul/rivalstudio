import { RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ButtonsValue, Description, Hello } from '../../shared/protocol'
import { joinCombo, splitCombo } from '../../shared/values'
import { hidUsageOf } from '../devices/keycodes'
import { keyLabel, layoutFor, numberedButtonName } from '../devices/registry'
import { useStore } from '../store/device-store'
import { PageFrame, Section } from './Page'

/** Browser `MouseEvent.button` → what it is, and rivalcfg's name for that action. */
const BUTTONS = [
  { label: 'Left', action: 'button1' },
  { label: 'Middle', action: 'button3' },
  { label: 'Right', action: 'button2' },
  { label: 'Back', action: 'button4' },
  { label: 'Forward', action: 'button5' },
] as const

interface Entry {
  id: number
  at: number
  kind: 'button' | 'key' | 'scroll'
  text: string
  /** Buttons of the connected mouse that are set to send this. */
  from: string
}

const LOG_LENGTH = 40
const RATE_WINDOW_MS = 400

/** Which buttons of the configured mouse are set to send `action`. */
function sources(
  action: string | undefined,
  description: Description | null,
  map: ButtonsValue | null,
) {
  if (!action || !description || !map) return ''
  const layout = layoutFor(description.device.family)
  const setting = description.settings.find((item) => item.kind === 'buttons')
  if (setting?.kind !== 'buttons') return ''
  return (
    setting.buttons
      // A button that sends its own action needs no explanation.
      .filter((button) => map.map[button.id] === action && button.id !== action)
      .map((button) => numberedButtonName(layout, button.id, button.label))
      .join(', ')
  )
}

function keyId(code: string, hello: Hello | null, layout: string) {
  const usage = hidUsageOf(code)
  return hello?.keys.layouts[layout]?.find((key) => key.code === usage)?.id
}

export function TestPage() {
  const service = useStore((s) => s.service)
  const description = useStore((s) => s.description)
  const applied = useStore((s) => s.applied)
  const hello = service.phase === 'ready' ? service.hello : null
  const demo = service.phase === 'ready' && service.demo

  const map = useMemo(() => {
    const setting = description?.settings.find((item) => item.kind === 'buttons')
    return setting ? ((applied[setting.name] as ButtonsValue | undefined) ?? null) : null
  }, [description, applied])
  const pollingRate = Number(applied.polling_rate) || null

  const pad = useRef<HTMLDivElement>(null)
  const nextId = useRef(1)
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set())
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set())
  const [counts, setCounts] = useState<number[]>([0, 0, 0, 0, 0])
  const [scroll, setScroll] = useState({ up: 0, down: 0, left: 0, right: 0 })
  const [lastScroll, setLastScroll] = useState<'up' | 'down' | 'left' | 'right' | null>(null)
  const [log, setLog] = useState<Entry[]>([])
  const [rate, setRate] = useState({ now: 0, peak: 0 })
  const [inside, setInside] = useState(false)

  // The lookups change with the mouse; the listeners below read the latest through this.
  const context = useRef({ description, map, hello })
  context.current = { description, map, hello }

  useEffect(() => {
    const target = pad.current
    if (!target) return
    const add = (kind: Entry['kind'], text: string, action?: string) => {
      const { description: d, map: m } = context.current
      const entry: Entry = {
        id: nextId.current++,
        at: performance.now(),
        kind,
        text,
        from: sources(action, d, m),
      }
      setLog((entries) => [entry, ...entries].slice(0, LOG_LENGTH))
    }

    const down = (event: MouseEvent) => {
      event.preventDefault()
      target.focus()
      const button = BUTTONS[event.button]
      setHeld((set) => new Set(set).add(event.button))
      setSeen((set) => new Set(set).add(event.button))
      setCounts((list) => list.map((n, index) => (index === event.button ? n + 1 : n)))
      add(
        'button',
        button ? `${button.label} button` : `Button ${event.button + 1}`,
        button?.action,
      )
    }
    const up = (event: MouseEvent) => {
      event.preventDefault()
      setHeld((set) => {
        const next = new Set(set)
        next.delete(event.button)
        return next
      })
    }
    const block = (event: Event) => event.preventDefault()

    let scrollTimer: ReturnType<typeof setTimeout> | undefined
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      const delta = horizontal ? event.deltaX : event.deltaY
      if (delta === 0) return
      const direction = horizontal ? (delta > 0 ? 'right' : 'left') : delta > 0 ? 'down' : 'up'
      setScroll((value) => ({ ...value, [direction]: value[direction] + 1 }))
      setLastScroll(direction)
      clearTimeout(scrollTimer)
      scrollTimer = setTimeout(() => setLastScroll(null), 250)
      add(
        'scroll',
        `Scroll ${direction}`,
        direction === 'up' ? 'scrollup' : direction === 'down' ? 'scrolldown' : undefined,
      )
    }

    const keysDown = new Set<string>()
    const key = (event: KeyboardEvent) => {
      if (event.repeat) return
      // Tab and Escape keep working so the keyboard can always leave the test area.
      if (event.key === 'Tab' || event.key === 'Escape') {
        if (event.key === 'Escape') target.blur()
        return
      }
      event.preventDefault()
      const { hello: h, map: m } = context.current
      const layout = m?.layout ?? 'qwerty'
      const id = keyId(event.code, h, layout)
      if (id) keysDown.add(id)
      // A button set to a key combination presses all its keys at once.
      const together = joinCombo([...keysDown])
      if (id && keysDown.size > 1 && m && Object.values(m.map).includes(together)) {
        const keys = h?.keys.layouts[layout] ?? []
        const text = splitCombo(together)
          .map((part) => keyLabel(part, keys))
          .join('+')
        add('key', `Keys ${text}`, together)
        return
      }
      const label = event.key.length === 1 ? event.key.toUpperCase() : event.key
      add('key', `Key ${label}`, id)
    }
    const keyUp = (event: KeyboardEvent) => {
      const { hello: h, map: m } = context.current
      const id = keyId(event.code, h, m?.layout ?? 'qwerty')
      if (id) keysDown.delete(id)
    }

    // Movement reports: counted over a short window while the pointer moves.
    let stamps: number[] = []
    const moved = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      stamps.push(event.timeStamp)
    }
    const coalesced = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      for (const part of event.getCoalescedEvents?.() ?? [event]) stamps.push(part.timeStamp)
    }
    const raw = 'onpointerrawupdate' in window
    const rateTimer = setInterval(() => {
      const first = stamps[0]
      const last = stamps[stamps.length - 1]
      const span = first !== undefined && last !== undefined ? last - first : 0
      // Needs a steady run of reports to mean anything.
      const now =
        stamps.length >= 20 && span > 100 ? Math.round(((stamps.length - 1) * 1000) / span) : 0
      stamps = []
      setRate((value) => ({ now, peak: Math.max(value.peak, now) }))
    }, RATE_WINDOW_MS)

    target.addEventListener('mousedown', down)
    target.addEventListener('mouseup', up)
    target.addEventListener('auxclick', block)
    target.addEventListener('contextmenu', block)
    target.addEventListener('wheel', wheel, { passive: false })
    target.addEventListener('keydown', key)
    target.addEventListener('keyup', keyUp)
    if (raw) target.addEventListener('pointerrawupdate', moved as EventListener)
    else target.addEventListener('pointermove', coalesced)
    const release = () => {
      setHeld(new Set())
      keysDown.clear()
    }
    window.addEventListener('blur', release)
    return () => {
      clearInterval(rateTimer)
      clearTimeout(scrollTimer)
      target.removeEventListener('mousedown', down)
      target.removeEventListener('mouseup', up)
      target.removeEventListener('auxclick', block)
      target.removeEventListener('contextmenu', block)
      target.removeEventListener('wheel', wheel)
      target.removeEventListener('keydown', key)
      target.removeEventListener('keyup', keyUp)
      target.removeEventListener('pointerrawupdate', moved as EventListener)
      target.removeEventListener('pointermove', coalesced)
      window.removeEventListener('blur', release)
    }
  }, [])

  const reset = () => {
    setSeen(new Set())
    setCounts([0, 0, 0, 0, 0])
    setScroll({ up: 0, down: 0, left: 0, right: 0 })
    setLog([])
    setRate({ now: 0, peak: 0 })
  }

  const chip = (index: number) => {
    const state = held.has(index) ? 'held' : seen.has(index) ? 'seen' : 'idle'
    return state === 'held'
      ? 'border-accent bg-accent text-accent-ink'
      : state === 'seen'
        ? 'border-ok/50 bg-ok/10 text-ink'
        : 'border-line bg-canvas text-muted'
  }
  const arrow = (direction: NonNullable<typeof lastScroll>) =>
    lastScroll === direction
      ? 'border-accent bg-accent text-accent-ink'
      : scroll[direction] > 0
        ? 'border-ok/50 bg-ok/10 text-ink'
        : 'border-line bg-canvas text-muted'

  return (
    <PageFrame
      title="Test"
      intro="Shows what the computer receives from the mouse, so you can check a button map, the wheel and the report rate. Nothing on this page is sent to the mouse."
    >
      {demo && (
        <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-warn text-xs">
          The mouse being edited is simulated. This page still shows the mouse in your hand, and
          “set on” refers to the simulated one.
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_19rem] items-start gap-5">
        <Section
          title="Test area"
          aside={
            <button type="button" className="btn btn-sm" onClick={reset}>
              <RotateCcw size={13} /> Clear
            </button>
          }
        >
          <div
            ref={pad}
            id="test-area"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: it must take focus to receive keys sent by remapped mouse buttons
            tabIndex={0}
            role="application"
            aria-label="Test area: press mouse buttons, scroll and move here"
            onPointerEnter={() => setInside(true)}
            onPointerLeave={() => setInside(false)}
            className={`flex flex-col gap-5 rounded-xl border border-dashed p-5 outline-none transition-colors focus-visible:border-accent ${
              inside ? 'border-accent/60 bg-accent/[0.04]' : 'border-line-strong bg-canvas/50'
            }`}
          >
            <p className="text-center text-muted">
              Press every button, scroll and move the mouse inside this area.
            </p>

            <div className="flex flex-col gap-2">
              <span className="label">Buttons</span>
              <div className="grid grid-cols-5 gap-2">
                {BUTTONS.map((button, index) => (
                  <div
                    key={button.label}
                    data-button={index}
                    className={`flex flex-col items-center gap-0.5 rounded-lg border py-2.5 transition-colors ${chip(index)}`}
                  >
                    <span className="font-medium">{button.label}</span>
                    <span className="text-xs opacity-75">{counts[index] ?? 0}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-5">
              <div className="flex flex-col gap-2">
                <span className="label">Wheel</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['up', 'down', 'left', 'right'] as const).map((direction) =>
                    (direction === 'left' || direction === 'right') &&
                    scroll.left + scroll.right === 0 ? null : (
                      <div
                        key={direction}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 capitalize transition-colors ${arrow(direction)}`}
                      >
                        <span className="font-medium">{direction}</span>
                        <span className="text-xs opacity-75">{scroll[direction]}</span>
                      </div>
                    ),
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <span className="label">Report rate</span>
                <div className="flex items-baseline gap-2 rounded-lg border border-line bg-canvas px-3 py-2">
                  <span className="font-semibold text-lg" id="rate-now">
                    {rate.now > 0 ? rate.now : '—'}
                  </span>
                  <span className="text-muted text-xs">Hz now</span>
                  <span className="ml-auto text-muted text-xs">
                    peak <span className="text-ink">{rate.peak > 0 ? rate.peak : '—'}</span>
                  </span>
                </div>
                <p className="text-faint text-xs">
                  Move in quick circles. Measured by the app, so it can read lower than the mouse
                  really sends{pollingRate ? ` (set to ${pollingRate} Hz)` : ''}.
                </p>
              </div>
            </div>
          </div>
        </Section>

        <Section title="Received">
          {log.length === 0 ? (
            <p className="text-muted">
              Nothing yet. A button set to a keyboard key shows up as that key.
            </p>
          ) : (
            <ol className="flex max-h-[26rem] flex-col gap-1 overflow-y-auto" id="test-log">
              {log.map((entry, index) => {
                const previous = log[index + 1]
                return (
                  <li
                    key={entry.id}
                    className={`flex items-baseline gap-2 rounded-md px-2 py-1 ${index === 0 ? 'bg-raised' : ''}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{entry.text}</span>
                      {entry.from && (
                        <span className="block text-accent text-xs">set on: {entry.from}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-faint text-xs">
                      {previous ? `+${Math.round(entry.at - previous.at)} ms` : ''}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </Section>
      </div>
    </PageFrame>
  )
}
