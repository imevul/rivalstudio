import { Check, ChevronDown, Download, Save, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, Dialog, DialogTrigger, Popover, Switch } from 'react-aria-components'
import { z } from 'zod'
import { useShallow } from 'zustand/react/shallow'
import type { SettingValues } from '../../shared/protocol'
import { activeProfile, useStore } from '../store/device-store'
import { profileValues } from '../store/logic'

/** The shape of an exported profile file. */
const ExportSchema = z.object({
  rivalstudio: z.literal('profile'),
  name: z.string().min(1).max(60),
  device: z.string(),
  values: z.record(z.string(), z.unknown()),
})

export function Toggle(props: {
  on: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
  label: string
  hint: string
}) {
  return (
    <Switch
      isSelected={props.on}
      isDisabled={props.disabled ?? false}
      onChange={props.onChange}
      className="group flex items-start gap-2.5 data-[disabled]:opacity-45"
    >
      <span className="mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full bg-line-strong px-0.5 transition-colors group-data-[selected]:bg-accent">
        <span className="size-4 rounded-full bg-ink transition-transform group-data-[selected]:translate-x-4 group-data-[selected]:bg-accent-ink" />
      </span>
      <span>
        <span className="block">{props.label}</span>
        <span className="block text-faint text-xs">{props.hint}</span>
      </span>
    </Switch>
  )
}

export function ProfileMenu() {
  const profiles = useStore((s) => s.profiles)
  const active = useStore(useShallow(activeProfile))
  const description = useStore((s) => s.description)
  const actions = useStore.getState()
  const [name, setName] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  if (!profiles || !description) return null

  const create = async () => {
    if (name.trim() && (await actions.saveProfile(name))) setName('')
  }

  const exportCurrent = () => {
    const state = useStore.getState()
    const title = active?.profile.name ?? 'Current settings'
    const body = {
      rivalstudio: 'profile',
      name: title,
      device: description.device.id,
      values: profileValues(state.draft, description.settings),
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `${title.replace(/[^\w-]+/g, '-').toLowerCase()}.rivalstudio.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const importFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const parsed = ExportSchema.parse(JSON.parse(await file.text()))
      await actions.importProfile(parsed.name, parsed.values as SettingValues)
    } catch {
      useStore.setState({
        notice: { id: Date.now(), tone: 'error', text: 'That is not a RivalStudio profile file.' },
      })
    }
  }

  return (
    <DialogTrigger>
      <Button className="btn btn-sm h-8 gap-1.5" aria-label="Profiles">
        <span className="text-faint">Profile</span>
        <span className="max-w-40 truncate">{active ? active.profile.name : 'None'}</span>
        {active?.modified && (
          <span className="size-1.5 rounded-full bg-warn" title="Changed since it was saved" />
        )}
        <ChevronDown size={14} className="text-faint" />
      </Button>
      <Popover placement="bottom start" className="popover w-80 outline-none">
        <Dialog aria-label="Profiles" className="flex flex-col outline-none">
          <div className="max-h-64 overflow-y-auto p-1.5">
            {profiles.profiles.length === 0 && (
              <p className="px-2.5 py-3 text-muted text-xs">
                A profile is a named copy of every setting on screen. Save one to switch back to it
                later.
              </p>
            )}
            {profiles.profiles.map((profile) => {
              const current = profile.id === profiles.activeId
              return (
                <div key={profile.id} className="group flex items-center rounded-md hover:bg-hover">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left"
                    onClick={() => void actions.loadProfile(profile.id)}
                  >
                    <Check size={14} className={current ? 'text-accent' : 'invisible'} />
                    <span className="truncate">{profile.name}</span>
                    {current && active?.modified && (
                      <span className="text-faint text-xs">changed</span>
                    )}
                  </button>
                  {current && active?.modified && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm px-2"
                      title={`Update “${profile.name}” with what is on screen`}
                      aria-label={`Update ${profile.name} with what is on screen`}
                      onClick={() => void actions.saveProfile(profile.name, profile.id)}
                    >
                      <Save size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm px-2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                    title={`Delete “${profile.name}”`}
                    aria-label={`Delete ${profile.name}`}
                    onClick={() => void actions.deleteProfile(profile.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )
            })}
          </div>

          <form
            className="flex gap-2 border-line border-t p-3"
            onSubmit={(event) => {
              event.preventDefault()
              void create()
            }}
          >
            <input
              className="field min-w-0 flex-1"
              aria-label="Name for a new profile"
              placeholder="Save current settings as…"
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="btn" disabled={!name.trim()}>
              Save
            </button>
          </form>

          <div className="flex gap-2 border-line border-t px-3 py-2.5">
            <button type="button" className="btn btn-sm flex-1" onClick={exportCurrent}>
              <Download size={13} /> Export
            </button>
            <button
              type="button"
              className="btn btn-sm flex-1"
              onClick={() => fileInput.current?.click()}
            >
              <Upload size={13} /> Import
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(event) => {
                void importFile(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>

          <div className="flex flex-col gap-3 border-line border-t p-3">
            <Toggle
              on={profiles.restoreOnConnect}
              onChange={(on) => void actions.setRestore(on)}
              label="Restore lighting when the mouse connects"
              hint="While RivalStudio is running. For mice that forget their colours."
            />
            {profiles.autostart.supported && (
              <Toggle
                on={profiles.autostart.enabled}
                disabled={!profiles.restoreOnConnect}
                onChange={(on) => void actions.setAutostart(on)}
                label="Also once at login"
                hint="Adds a login entry that re-sends the colours without opening the app."
              />
            )}
            {!profiles.persistent && (
              <p className="text-faint text-xs">
                Simulated mouse: profiles are kept only until RivalStudio closes.
              </p>
            )}
          </div>
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}
