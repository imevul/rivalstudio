import { RefreshCw } from 'lucide-react'
import { Toggle } from '../shell/ProfileMenu'
import { useStore } from '../store/device-store'
import { Facts, PageFrame, Section } from './Page'

export function SettingsPage() {
  const service = useStore((s) => s.service)
  const livePreview = useStore((s) => s.livePreview)
  const setLivePreview = useStore((s) => s.setLivePreview)
  const sidebarOpen = useStore((s) => s.sidebarOpen)
  const toggleSidebar = useStore((s) => s.toggleSidebar)
  const profiles = useStore((s) => s.profiles)
  const description = useStore((s) => s.description)
  const setRestore = useStore((s) => s.setRestore)
  const setAutostart = useStore((s) => s.setAutostart)
  const retry = useStore((s) => s.retry)
  const hello = service.phase === 'ready' ? service.hello : null
  const udev = hello?.udev

  return (
    <PageFrame
      title="Settings"
      intro="Preferences for RivalStudio itself. Nothing here is written to a mouse."
    >
      <Section title="Editing">
        <Toggle
          on={livePreview}
          onChange={setLivePreview}
          label="Live preview"
          hint="Send colour and sensitivity changes to the mouse as you make them, without saving. Button maps are never sent live."
        />
        <Toggle
          on={sidebarOpen}
          onChange={toggleSidebar}
          label="Show page names in the sidebar"
          hint="Off keeps only the icons. The menu button in the top bar does the same."
        />
      </Section>

      <Section title={description ? `Lighting — ${description.device.name}` : 'Lighting'}>
        {profiles ? (
          <>
            <Toggle
              on={profiles.restoreOnConnect}
              onChange={(on) => void setRestore(on)}
              label="Restore lighting when the mouse connects"
              hint="While RivalStudio is running. For mice that forget their colours."
            />
            {profiles.autostart.supported && (
              <Toggle
                on={profiles.autostart.enabled}
                disabled={!profiles.restoreOnConnect}
                onChange={(on) => void setAutostart(on)}
                label="Also once at login"
                hint="Adds a login entry that re-sends the colours without opening the app."
              />
            )}
            {!profiles.persistent && (
              <p className="text-faint text-xs">
                Simulated mouse: these choices are kept only until RivalStudio closes.
              </p>
            )}
          </>
        ) : (
          <p className="text-muted">Connect a mouse to choose how its lighting is restored.</p>
        )}
      </Section>

      <Section
        title="rivalcfg"
        aside={
          <button type="button" className="btn btn-sm" onClick={() => void retry()}>
            <RefreshCw size={13} /> Check again
          </button>
        }
      >
        {hello ? (
          <Facts
            rows={[
              ['Version', hello.rivalcfg.version],
              [
                'Location',
                <code key="p" className="font-mono text-[12.5px]">
                  {hello.rivalcfg.path}
                </code>,
              ],
              [
                'Python',
                <span key="py">
                  {hello.python.version}{' '}
                  <code className="font-mono text-[12.5px] text-muted">
                    {hello.python.executable}
                  </code>
                </span>,
              ],
              ['Supported models', String(hello.modelCount)],
              ...(udev
                ? ([
                    [
                      'Access rules',
                      <span
                        key="u"
                        className={udev.installed && udev.upToDate ? 'text-ok' : 'text-warn'}
                      >
                        {!udev.installed
                          ? 'Not installed'
                          : udev.upToDate
                            ? 'Installed and up to date'
                            : 'Installed, but out of date'}
                        <code className="ml-2 font-mono text-[12.5px] text-muted">
                          {udev.rulesPath}
                        </code>
                      </span>,
                    ],
                  ] as [string, React.ReactNode][])
                : []),
            ]}
          />
        ) : (
          <p className="text-muted">
            {service.phase === 'starting' ? 'Looking for rivalcfg…' : 'rivalcfg was not found.'}
          </p>
        )}
        {udev && !(udev.installed && udev.upToDate) && (
          <div className="flex flex-col gap-1.5">
            <p className="text-muted text-xs">Run once in a terminal, then replug the mouse:</p>
            <code className="selectable rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-[12.5px]">
              {udev.fixCommand}
            </code>
          </div>
        )}
        <p className="text-faint text-xs">
          To use a different installation, start RivalStudio with the RIVALSTUDIO_PYTHON environment
          variable pointing at its Python.
        </p>
      </Section>
    </PageFrame>
  )
}
