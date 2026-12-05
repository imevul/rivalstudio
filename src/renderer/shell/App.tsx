import {
  BatteryMedium,
  Check,
  CircleAlert,
  Copy,
  Ellipsis,
  FlaskConical,
  Info,
  LoaderCircle,
  Menu as MenuIcon,
  Mouse,
  RefreshCw,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import {
  Button,
  Dialog,
  Heading,
  Menu,
  MenuItem,
  MenuTrigger,
  Modal,
  ModalOverlay,
  Popover,
  Switch,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from 'react-aria-components'
import type { Description, Device, Hello, ServiceState } from '../../shared/protocol'
import { backend } from '../backend'
import { layoutFor } from '../devices/registry'
import { AboutPage } from '../pages/AboutPage'
import { SettingsPage } from '../pages/SettingsPage'
import { TestPage } from '../pages/TestPage'
import { ButtonsPanel } from '../panels/ButtonsPanel'
import { LightingPanel } from '../panels/LightingPanel'
import { SettingsList } from '../panels/SettingsList'
import { DeviceStage } from '../stage/DeviceStage'
import { selectUnapplied, selectUnsaved, useStore } from '../store/device-store'
import { groupByTab, TAB_LABELS, type TabId } from '../store/logic'
import { ProfileMenu } from './ProfileMenu'
import { Sidebar } from './Sidebar'

export function App() {
  const init = useStore((state) => state.init)
  const service = useStore((state) => state.service)
  useEffect(() => init(), [init])

  const page = useStore((state) => state.page)

  return (
    <div className="flex h-full flex-col">
      <Header state={service} />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          {page === 'device' && <DevicePage state={service} />}
          {page === 'test' && <TestPage />}
          {page === 'settings' && <SettingsPage />}
          {page === 'about' && <AboutPage />}
        </div>
      </div>
      <NoticeBar />
    </div>
  )
}

function DevicePage(props: { state: ServiceState }) {
  const { state } = props
  if (state.phase === 'starting') {
    return (
      <Centered>
        <LoaderCircle className="animate-spin text-muted" />
        <p className="text-muted">Looking for rivalcfg…</p>
      </Centered>
    )
  }
  if (state.phase === 'no-rivalcfg') return <NoRivalcfg state={state} />
  if (state.phase === 'failed') return <Failed state={state} />
  return <Ready state={state} />
}

function Centered(props: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-auto p-8 text-center">
      {props.children}
    </div>
  )
}

function Code(props: { children: string }) {
  return (
    <code className="selectable block rounded-lg border border-line bg-canvas px-3 py-2 text-left font-mono text-[12.5px]">
      {props.children}
    </code>
  )
}

// ───────────────────────── states without a device ─────────────────────────

function NoRivalcfg(props: { state: Extract<ServiceState, { phase: 'no-rivalcfg' }> }) {
  const { state } = props
  const retry = useStore((s) => s.retry)
  const linux = state.platform === 'linux'
  return (
    <Centered>
      <div className="card flex max-w-xl flex-col gap-4 p-7 text-left">
        <h1 className="font-semibold text-xl">rivalcfg is not installed</h1>
        <p className="text-muted">
          RivalStudio is a window on top of rivalcfg, the open source tool that talks to SteelSeries
          mice. Install it, then check again.
        </p>
        {state.standalone && (
          <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-warn text-xs">
            Found {state.standalone}, but it is a standalone build with no Python library inside.
            RivalStudio needs the Python package.
          </p>
        )}
        <div className="flex flex-col gap-2">
          <span className="label">
            {linux ? 'With your package manager, or with pipx' : 'With pipx'}
          </span>
          <Code>pipx install rivalcfg</Code>
          {linux && (
            <>
              <span className="label mt-2">Then allow access without root (once)</span>
              <Code>sudo rivalcfg --update-udev</Code>
            </>
          )}
        </div>
        {state.attempts.length > 0 && (
          <details className="text-muted text-xs">
            <summary className="cursor-pointer">Where RivalStudio looked</summary>
            <ul className="selectable mt-2 flex flex-col gap-1 font-mono">
              {state.attempts.map((attempt) => (
                <li key={attempt.python + attempt.source}>
                  {attempt.python} <span className="text-faint">({attempt.source})</span> —{' '}
                  {attempt.outcome}
                </li>
              ))}
            </ul>
            <p className="mt-2">
              Set the RIVALSTUDIO_PYTHON environment variable to point at a specific Python.
            </p>
          </details>
        )}
        <button type="button" className="btn btn-primary self-start" onClick={() => void retry()}>
          <RefreshCw size={14} /> Check again
        </button>
      </div>
    </Centered>
  )
}

function Failed(props: { state: Extract<ServiceState, { phase: 'failed' }> }) {
  const retry = useStore((s) => s.retry)
  return (
    <Centered>
      <CircleAlert className="text-danger" size={28} />
      <h1 className="font-semibold text-lg">{props.state.message}</h1>
      {props.state.detail && (
        <pre className="selectable max-h-48 max-w-2xl overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-panel p-3 text-left font-mono text-muted text-xs">
          {props.state.detail}
        </pre>
      )}
      <button type="button" className="btn btn-primary" onClick={() => void retry()}>
        <RefreshCw size={14} /> Try again
      </button>
    </Centered>
  )
}

function DemoPicker(props: { compact?: boolean }) {
  const setDemo = useStore((s) => s.setDemo)
  const [models, setModels] = useState<Device[]>([])
  const [choice, setChoice] = useState('1038:183c')
  useEffect(() => {
    backend
      .invoke('catalog', {})
      .then((catalog) => setModels(catalog.models))
      .catch(() => {})
  }, [])
  return (
    <div className="flex items-center gap-2">
      <select
        aria-label="Mouse model to simulate"
        className={`field ${props.compact ? 'w-56' : 'w-72'}`}
        value={choice}
        onChange={(event) => setChoice(event.target.value)}
      >
        {models.map((model) => (
          <option key={model.id} value={model.id}>
            {model.name.replace(/^SteelSeries /, '')}
          </option>
        ))}
      </select>
      <button type="button" className="btn" onClick={() => void setDemo(choice)}>
        <FlaskConical size={14} /> Try it simulated
      </button>
    </div>
  )
}

function NoDevice(props: { hello: Hello }) {
  const udev = props.hello.udev
  const udevProblem = udev && (!udev.installed || !udev.upToDate)
  return (
    <Centered>
      <Mouse size={40} strokeWidth={1.2} className="text-faint" />
      <h1 className="font-semibold text-xl">No supported mouse found</h1>
      <p className="max-w-md text-muted">
        Plug in a SteelSeries mouse and it will show up here by itself. rivalcfg{' '}
        {props.hello.rivalcfg.version} knows {props.hello.modelCount} models.
      </p>
      {udevProblem && udev && (
        <div className="card flex max-w-md flex-col gap-2 p-4 text-left">
          <p className="text-warn">
            {udev.installed
              ? 'The access rules for SteelSeries mice are out of date.'
              : 'Linux needs a rule before a normal user may configure the mouse.'}
          </p>
          <Code>{udev.fixCommand}</Code>
          <p className="text-muted text-xs">Run it once in a terminal, then replug the mouse.</p>
        </div>
      )}
      <div className="mt-4 flex flex-col items-center gap-2">
        <span className="label">No mouse at hand?</span>
        <DemoPicker />
        <p className="max-w-sm text-faint text-xs">
          A simulated mouse shows the whole app. Nothing is sent to any real device.
        </p>
      </div>
    </Centered>
  )
}

// ─────────────────────────────── the editor ───────────────────────────────

function Ready(props: { state: Extract<ServiceState, { phase: 'ready' }> }) {
  const { state } = props
  const deviceId = useStore((s) => s.deviceId)
  const description = useStore((s) => s.description)
  const loading = useStore((s) => s.loading)
  const loadError = useStore((s) => s.loadError)
  const selectDevice = useStore((s) => s.selectDevice)

  return (
    <>
      {state.devices.length === 0 ? (
        <NoDevice hello={state.hello} />
      ) : loading || !deviceId ? (
        <Centered>
          <LoaderCircle className="animate-spin text-muted" />
        </Centered>
      ) : loadError || !description ? (
        <Centered>
          <CircleAlert className="text-danger" size={28} />
          <h1 className="font-semibold text-lg">This mouse could not be opened</h1>
          <p className="selectable max-w-lg whitespace-pre-line text-muted">{loadError}</p>
          {state.hello.udev && (
            <div className="flex max-w-md flex-col gap-2">
              <p className="text-muted text-xs">On Linux this is usually a missing access rule:</p>
              <Code>{state.hello.udev.fixCommand}</Code>
            </div>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void selectDevice(deviceId)}
          >
            <RefreshCw size={14} /> Try again
          </button>
        </Centered>
      ) : (
        <Editor description={description} hello={state.hello} />
      )}
    </>
  )
}

function Header(props: { state: ServiceState }) {
  const ready = props.state.phase === 'ready' ? props.state : null
  const sidebarOpen = useStore((s) => s.sidebarOpen)
  const toggleSidebar = useStore((s) => s.toggleSidebar)
  const deviceId = useStore((s) => s.deviceId)
  const status = useStore((s) => s.status)
  const unsaved = useStore(selectUnsaved)
  const selectDevice = useStore((s) => s.selectDevice)
  const setDemo = useStore((s) => s.setDemo)
  const devices = ready?.devices ?? []
  const device = devices.find((item) => item.id === deviceId)

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-line border-b bg-panel pr-4 pl-2">
      <button
        type="button"
        className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-ink"
        aria-label={sidebarOpen ? 'Collapse the sidebar' : 'Expand the sidebar'}
        aria-expanded={sidebarOpen}
        aria-controls="sidebar"
        title={sidebarOpen ? 'Collapse the sidebar' : 'Expand the sidebar'}
        onClick={toggleSidebar}
      >
        <MenuIcon size={18} />
      </button>
      <span className="font-semibold tracking-tight">RivalStudio</span>
      <span className="h-4 w-px bg-line-strong" />
      {devices.length > 1 ? (
        <select
          aria-label="Mouse"
          className="field h-8"
          value={deviceId ?? ''}
          onChange={(event) => void selectDevice(event.target.value)}
        >
          {devices.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      ) : (
        <span className="flex items-center gap-2 text-muted">
          <span className={`size-2 rounded-full ${device ? 'bg-ok' : 'bg-faint'}`} />
          {device ? device.name : ready ? 'No mouse connected' : 'Not ready'}
        </span>
      )}
      {device && <ProfileMenu />}
      {status?.battery && (
        <span className="flex items-center gap-1 text-muted text-xs">
          <BatteryMedium size={15} /> {status.battery.level}%
          {status.battery.charging ? ' · charging' : ''}
        </span>
      )}
      {status?.firmware && <span className="text-faint text-xs">Firmware {status.firmware}</span>}
      {ready?.demo && (
        <span className="flex items-center gap-2 rounded-full border border-warn/40 bg-warn/10 py-0.5 pr-1 pl-2.5 text-warn text-xs">
          <FlaskConical size={13} /> Simulated — nothing is sent to a real mouse
          <button
            type="button"
            className="rounded-full px-2 py-0.5 hover:bg-warn/20"
            onClick={() => void setDemo(null)}
          >
            Leave
          </button>
        </span>
      )}
      <span className="flex-1" />
      {device && unsaved && (
        <span className="flex items-center gap-1.5 text-warn text-xs">
          <span className="size-1.5 rounded-full bg-warn" /> Not saved to the mouse
        </span>
      )}
      {ready && <span className="text-faint text-xs">rivalcfg {ready.hello.rivalcfg.version}</span>}
    </header>
  )
}

function Editor(props: { description: Description; hello: Hello }) {
  const { description, hello } = props
  const tab = useStore((s) => s.tab)
  const setTab = useStore((s) => s.setTab)
  const layout = layoutFor(description.device.family)
  const groups = groupByTab(description.settings)
  const tabs = [...groups.keys()]
  const active = tabs.includes(tab) ? tab : (tabs[0] ?? 'advanced')
  const { saved } = description
  const unparsed = Object.keys(saved.unparsed)

  return (
    <>
      <div className="flex min-h-0 flex-1">
        <main className="relative min-w-0 flex-1">
          <DeviceStage description={description} hello={hello} />
          <p className="absolute right-4 bottom-3 left-4 flex items-center gap-1.5 text-faint text-xs">
            <Info size={13} className="shrink-0" />
            {saved.source === 'file'
              ? 'Showing what rivalcfg last saved to this mouse. A mouse cannot report its own settings.'
              : 'Nothing has been saved with rivalcfg yet, so this shows factory defaults.'}
            {saved.problem && <span className="text-warn"> {saved.problem}</span>}
            {unparsed.length > 0 && (
              <span className="text-warn"> Could not read: {unparsed.join(', ')}.</span>
            )}
          </p>
        </main>
        <aside className="flex w-[25.5rem] shrink-0 flex-col border-line border-l bg-panel/60">
          <Tabs
            selectedKey={active}
            onSelectionChange={(key) => setTab(key as TabId)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabList
              aria-label="Settings"
              className="flex shrink-0 gap-1 border-line border-b px-3 pt-2"
            >
              {tabs.map((id) => (
                <Tab
                  key={id}
                  id={id}
                  className="-mb-px cursor-default border-transparent border-b-2 px-2.5 py-2 font-medium text-muted outline-none hover:text-ink data-[focus-visible]:text-accent data-[selected]:border-accent data-[selected]:text-ink"
                >
                  {TAB_LABELS[id]}
                </Tab>
              ))}
            </TabList>
            {tabs.map((id) => {
              const settings = groups.get(id) ?? []
              const buttons = settings.find((setting) => setting.kind === 'buttons')
              return (
                <TabPanel
                  key={id}
                  id={id}
                  className="min-h-0 flex-1 overflow-y-auto p-4 outline-none"
                >
                  {id === 'buttons' && buttons?.kind === 'buttons' ? (
                    <ButtonsPanel setting={buttons} hello={hello} layout={layout} />
                  ) : id === 'lighting' ? (
                    <LightingPanel settings={settings} layout={layout} />
                  ) : (
                    <SettingsList settings={settings} />
                  )}
                </TabPanel>
              )
            })}
          </Tabs>
        </aside>
      </div>
      <ActionBar canSave={description.capabilities.save} />
      <Confirmations />
    </>
  )
}

function ActionBar(props: { canSave: boolean }) {
  const livePreview = useStore((s) => s.livePreview)
  const busy = useStore((s) => s.busy)
  const unsaved = useStore(selectUnsaved)
  const unapplied = useStore(selectUnapplied)
  const actions = useStore.getState()
  const idle = busy === 'idle'

  return (
    <footer className="flex h-14 shrink-0 items-center gap-2 border-line border-t bg-panel px-4">
      <Switch
        isSelected={livePreview}
        onChange={actions.setLivePreview}
        className="group flex items-center gap-2 text-muted"
      >
        <span className="flex h-5 w-9 items-center rounded-full bg-line-strong px-0.5 transition-colors group-data-[selected]:bg-accent">
          <span className="size-4 rounded-full bg-ink transition-transform group-data-[selected]:translate-x-4 group-data-[selected]:bg-accent-ink" />
        </span>
        Live preview
      </Switch>
      <span className="text-faint text-xs">
        {livePreview
          ? 'Colours and sensitivity change on the mouse as you edit.'
          : 'Nothing is sent until you apply.'}
      </span>
      <span className="flex-1" />
      <button type="button" className="btn btn-ghost" onClick={() => void actions.copyCommand()}>
        <Copy size={14} /> Copy as rivalcfg command
      </button>
      <MenuTrigger>
        <Button className="btn btn-ghost w-9 px-0" aria-label="More actions">
          <Ellipsis size={16} />
        </Button>
        <Popover placement="top end" className="popover min-w-56 p-1">
          <Menu className="outline-none">
            <MenuItem
              className="cursor-default rounded-md px-3 py-2 outline-none data-[focused]:bg-hover"
              onAction={() => void actions.reapplyAll()}
            >
              Send everything again
            </MenuItem>
            <MenuItem
              className="cursor-default rounded-md px-3 py-2 text-danger outline-none data-[focused]:bg-hover"
              onAction={() => actions.setConfirm('reset')}
            >
              Reset to factory settings…
            </MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
      <button
        type="button"
        className="btn"
        disabled={!idle || (!unsaved && !unapplied)}
        onClick={() => void actions.revert()}
      >
        Revert
      </button>
      {unapplied && (
        <button
          type="button"
          className="btn"
          disabled={!idle}
          onClick={() => void actions.applyNow()}
        >
          Apply without saving
        </button>
      )}
      <button
        type="button"
        className="btn btn-primary min-w-32"
        disabled={!idle || !props.canSave || (!unsaved && !unapplied)}
        onClick={() => void actions.save()}
      >
        {busy === 'saving' ? <LoaderCircle size={14} className="animate-spin" /> : null}
        Save to mouse
      </button>
    </footer>
  )
}

function Confirmations() {
  const confirm = useStore((s) => s.confirm)
  const actions = useStore.getState()
  const close = () => actions.setConfirm(null)
  const leftClick = confirm === 'left-click'
  return (
    <ModalOverlay
      isOpen={confirm !== null}
      onOpenChange={(open) => !open && close()}
      isDismissable
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6"
    >
      <Modal className="popover w-full max-w-md p-6 outline-none">
        <Dialog role="alertdialog" className="flex flex-col gap-3 outline-none">
          <Heading slot="title" className="font-semibold text-lg">
            {leftClick ? 'Save without a left click?' : 'Reset to factory settings?'}
          </Heading>
          <p className="text-muted">
            {leftClick
              ? 'No button would act as left click any more. Saving keeps it that way after replugging. You can still undo it here with the keyboard (Tab and Enter) or with “rivalcfg -r”.'
              : 'Every setting on the mouse goes back to how it left the factory, and that is saved to the mouse.'}
          </p>
          <div className="mt-2 flex justify-end gap-2">
            {/* biome-ignore lint/a11y/noAutofocus: the safe choice takes focus in a confirmation */}
            <button type="button" className="btn" autoFocus onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void (leftClick ? actions.save(true) : actions.resetToFactory())}
            >
              {leftClick ? 'Save anyway' : 'Reset the mouse'}
            </button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  )
}

function NoticeBar() {
  const notice = useStore((s) => s.notice)
  const dismiss = useStore((s) => s.dismissNotice)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(dismiss, notice.tone === 'error' ? 9000 : 3500)
    return () => clearTimeout(timer)
  }, [notice, dismiss])
  if (!notice) return null
  const tone =
    notice.tone === 'error' ? 'text-danger' : notice.tone === 'ok' ? 'text-ok' : 'text-accent'
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[4.5rem] z-40 flex justify-center px-4">
      <div
        key={notice.id}
        role={notice.tone === 'error' ? 'alert' : 'status'}
        className="notice popover pointer-events-auto flex max-w-xl items-start gap-2.5 px-3.5 py-2.5"
      >
        <span className={`mt-0.5 ${tone}`}>
          {notice.tone === 'error' ? (
            <CircleAlert size={16} />
          ) : notice.tone === 'ok' ? (
            <Check size={16} />
          ) : (
            <Info size={16} />
          )}
        </span>
        <div className="selectable">
          <p>{notice.text}</p>
          {notice.hint && <p className="text-muted text-xs">{notice.hint}</p>}
        </div>
        <button
          type="button"
          className="text-faint hover:text-ink"
          aria-label="Dismiss"
          onClick={dismiss}
        >
          <X size={15} />
        </button>
      </div>
    </div>
  )
}
