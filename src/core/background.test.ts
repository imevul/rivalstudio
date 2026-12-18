import { existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BackendError,
  type Description,
  type ProfileStepResult,
  type ProfilesState,
  type ServiceState,
} from '../shared/protocol'
import { type AccentSource, kdeAccentSource, kdeGlobalsFiles, parseKdeAccent } from './accent'
import { appLoginEntry, appLoginFile } from './autostart'
import { asksCurrentProfile, currentProfileLines, profileCommand } from './cli'
import { nextIndex, RivalService } from './service'
import { SettingsStore } from './settings-store'

const bridgePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../bridge/rivalstudio_bridge.py',
)
const RIVAL5 = '1038:183c'
const RIVAL600 = '1038:1724'
const folder = () => mkdtempSync(join(tmpdir(), 'rivalstudio-test-'))

describe('parseKdeAccent', () => {
  it('prefers the explicit accent colour', () => {
    const text =
      '[Colors:Selection]\nBackgroundNormal=61,174,233\n\n[General]\nAccentColor=153,0,195\n'
    expect(parseKdeAccent(text)).toBe('#9900c3')
  })
  it('falls back to the colour scheme', () => {
    expect(parseKdeAccent('[Colors:Selection]\nBackgroundNormal = 61,174,233\n')).toBe('#3daee9')
  })
  it('ignores other sections, bad values and empty files', () => {
    expect(parseKdeAccent('[WM]\nAccentColor=1,2,3\n')).toBeNull()
    expect(parseKdeAccent('[General]\nAccentColor=300,0,0\n')).toBeNull()
    expect(parseKdeAccent('[General]\nAccentColor=red\n')).toBeNull()
    expect(parseKdeAccent('')).toBeNull()
  })
  it('reads the file from the config folder, if there is one', () => {
    const home = folder()
    expect(kdeGlobalsFiles({ XDG_CONFIG_HOME: '/x' }, '/home/u')).toEqual([
      '/x/kdeglobals',
      '/home/u/.config/kdeglobals',
    ])
    const source = kdeAccentSource({ XDG_CONFIG_HOME: home }, join(home, 'nobody'))
    expect(source.read()).toBeNull()
    writeFileSync(join(home, 'kdeglobals'), '[General]\nAccentColor=0,128,255\n')
    expect(source.read()).toBe('#0080ff')
  })
})

describe('kdeAccentSource', () => {
  it('notices when KDE replaces the file', async () => {
    const home = folder()
    const file = join(home, 'kdeglobals')
    writeFileSync(file, '[General]\nAccentColor=0,128,255\n')
    const source = kdeAccentSource({ XDG_CONFIG_HOME: home }, join(home, 'nobody'))
    const changed = new Promise<void>((resolve) => {
      const stop = source.watch(() => {
        stop()
        resolve()
      })
    })
    // KDE writes a new file and moves it into place.
    writeFileSync(`${file}.new`, '[General]\nAccentColor=255,0,0\n')
    renameSync(`${file}.new`, file)
    await changed
    expect(source.read()).toBe('#ff0000')
  })
})

describe('profile commands', () => {
  it('reads them from a command line, wherever they are', () => {
    expect(profileCommand(['/opt/rs', '--next-profile'])).toEqual({ direction: 'next' })
    expect(profileCommand(['rs', '--enable-x', '--previous-profile', '.'])).toEqual({
      direction: 'previous',
    })
    expect(profileCommand(['rs', '--profile=Night shift'])).toEqual({ name: 'Night shift' })
    expect(profileCommand(['rs', '--profile', 'Game'])).toEqual({ name: 'Game' })
    expect(profileCommand(['rs', '--profile', '--hidden'])).toBeNull()
    expect(profileCommand(['rs', '--profile='])).toBeNull()
    expect(profileCommand(['rs', '--hidden'])).toBeNull()
  })
  it('a bare --profile asks for the active profile instead', () => {
    expect(asksCurrentProfile(['rs', '--profile'])).toBe(true)
    expect(asksCurrentProfile(['rs', '--profile', '--hidden'])).toBe(true)
    expect(asksCurrentProfile(['rs', '--profile', 'Game'])).toBe(false)
    expect(asksCurrentProfile(['rs', '--profile=Game'])).toBe(false)
    expect(asksCurrentProfile(['rs', '--next-profile'])).toBe(false)
    expect(asksCurrentProfile(['rs'])).toBe(false)

    const file = join(folder(), 'profiles.json')
    expect(currentProfileLines(file)).toEqual([])
    const entry = (name: string | null) => ({
      profiles: [
        { id: 'a', name: 'Day' },
        { id: 'b', name: 'Night' },
      ],
      activeId: name,
    })
    const write = (devices: object) => writeFileSync(file, JSON.stringify({ version: 1, devices }))
    write({ '1038:183c': entry('b') })
    expect(currentProfileLines(file)).toEqual(['Night'])
    write({ '1038:183c': entry('b'), '1038:1724': entry(null) })
    expect(currentProfileLines(file)).toEqual(['Night'])
    write({ '1038:183c': entry('b'), '1038:1724': entry('a') })
    expect(currentProfileLines(file)).toEqual(['1038:183c\tNight', '1038:1724\tDay'])
    write({ '1038:183c': entry('gone') })
    expect(currentProfileLines(file)).toEqual([])
    writeFileSync(file, 'not json')
    expect(currentProfileLines(file)).toEqual([])
    expect(readFileSync(file, 'utf8')).toBe('not json')
  })
  it('wraps around the list', () => {
    expect(nextIndex(2, 3, 1)).toBe(0)
    expect(nextIndex(0, 3, -1)).toBe(2)
    expect(nextIndex(-1, 3, -1)).toBe(2)
    expect(nextIndex(-1, 0, 1)).toBe(-1)
  })
})

describe('SettingsStore and the login entry', () => {
  it('keeps settings across reloads and survives a broken file', () => {
    const file = join(folder(), 'nested', 'settings.json')
    expect(new SettingsStore(file).value).toEqual({
      background: false,
      startHidden: false,
      accentSync: false,
      notifySwitch: true,
      untestedCombos: false,
    })
    new SettingsStore(file).update({ accentSync: true })
    expect(new SettingsStore(file).value.accentSync).toBe(true)
    writeFileSync(file, '{ nope')
    expect(new SettingsStore(file).value.accentSync).toBe(false)
    expect(new SettingsStore(null).update({ background: true }).background).toBe(true)
  })
  it('starts the app hidden', () => {
    expect(appLoginEntry(['/opt/My Apps/RivalStudio.AppImage'])).toContain(
      'Exec="/opt/My Apps/RivalStudio.AppImage" "--hidden"',
    )
  })
})

/** An accent colour the test changes by hand. */
function fakeAccent(initial: string | null) {
  let color = initial
  let notify: (() => void) | null = null
  const source: AccentSource = {
    read: () => color,
    watch(onChange) {
      notify = onChange
      return () => {
        notify = null
      }
    },
  }
  return {
    source,
    set(next: string | null) {
      color = next
      notify?.()
    },
  }
}

describe('RivalService in the background (dry run)', () => {
  let service: RivalService
  afterEach(() => service?.stop())

  const until = (target: RivalService, done: (state: ServiceState) => boolean) =>
    new Promise<ServiceState>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out')), 8000)
      const check = (state: ServiceState) => {
        if (!done(state)) return
        clearTimeout(timer)
        stop()
        resolve(state)
      }
      const stop = target.subscribe(check)
      check(target.state)
    })
  const ready = (target: RivalService) => until(target, (state) => state.phase === 'ready')
  const sent = (target: RivalService, seq: number) =>
    until(target, (state) => (state.external?.seq ?? 0) >= seq)

  function start(device: string, extra: Partial<ConstructorParameters<typeof RivalService>[0]>) {
    const home = folder()
    const env = {
      ...process.env,
      RIVALSTUDIO_FORCE_DRY: '1',
      RIVALSTUDIO_DEMO: device,
      XDG_CONFIG_HOME: home,
      XDG_DATA_HOME: join(home, 'data'),
    }
    service = new RivalService({ bridgePath, env, ...extra })
    void service.start()
    return { env, home }
  }

  for (const device of [RIVAL5, RIVAL600]) {
    it(`sets every light zone of ${device} to the accent colour, unsaved`, async () => {
      const accent = fakeAccent('#9900c3')
      start(device, { accentSource: accent.source })
      await ready(service)
      expect(service.state.app.accent).toEqual({ available: true, color: '#9900c3' })
      // Off by default: nothing is sent on its own.
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(service.state.external).toBeNull()

      await service.invoke('setSettings', { accentSync: true })
      let state = await sent(service, 1)
      const description = (await service.invoke('describe', { device })) as Description
      const zones = description.settings.filter((s) => s.kind === 'color')
      const animated = description.settings.filter((s) => s.kind === 'gradient')
      expect(zones.length + animated.length).toBeGreaterThan(0)
      const expected: Record<string, unknown> = {}
      for (const zone of zones) expected[zone.name] = '#9900c3'
      for (const zone of animated) expected[zone.name] = { kind: 'solid', color: '#9900c3' }
      // Only light zones: not the on-click colour, brightness or anything else.
      expect(state.external).toMatchObject({ device, values: expected, profileId: null })

      accent.set('#00aa55')
      state = await sent(service, 2)
      expect(state.app.accent.color).toBe('#00aa55')
      const [name] = Object.keys(expected)
      expect(state.external?.values[name as string]).toEqual(
        zones.length > 0 ? '#00aa55' : { kind: 'solid', color: '#00aa55' },
      )

      // Turning it off stops the following.
      await service.invoke('setSettings', { accentSync: false })
      accent.set('#123456')
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(service.state.external?.seq).toBe(2)
    })
  }

  it('offers no colour sync without an accent colour, and no tray in a browser', async () => {
    start(RIVAL5, {})
    await ready(service)
    expect(service.state.app.accent.available).toBe(false)
    expect(service.state.app.shell).toEqual({ tray: false, loginStart: false, launch: null })
    await service.invoke('setSettings', { background: true, startHidden: true })
    expect(service.state.app.settings).toMatchObject({ background: false, startHidden: false })
  })

  it('writes and removes the login entry with the settings', async () => {
    const settingsFile = join(folder(), 'settings.json')
    const { env } = start(RIVAL5, {
      settingsFile,
      shell: { tray: true, loginCommand: ['/opt/RivalStudio.AppImage'] },
    })
    await ready(service)
    expect(service.state.app.shell).toEqual({ tray: true, loginStart: true, launch: null })
    // Starting hidden needs the tray icon.
    await service.invoke('setSettings', { startHidden: true })
    expect(existsSync(appLoginFile(env))).toBe(false)
    await service.invoke('setSettings', { background: true, startHidden: true })
    expect(readFileSync(appLoginFile(env), 'utf8')).toContain(
      'Exec="/opt/RivalStudio.AppImage" "--hidden"',
    )
    expect(JSON.parse(readFileSync(settingsFile, 'utf8'))).toMatchObject({
      background: true,
      startHidden: true,
    })
    // Changing one setting leaves the others as they were.
    await service.invoke('setSettings', { accentSync: true })
    expect(service.state.app.settings).toEqual({
      background: true,
      startHidden: true,
      accentSync: true,
      notifySwitch: true,
      untestedCombos: false,
    })
    await service.invoke('setSettings', { background: false })
    expect(service.state.app.settings.startHidden).toBe(false)
    expect(service.state.app.settings.accentSync).toBe(true)
    expect(existsSync(appLoginFile(env))).toBe(false)
  })

  it('offers combinations on untested mice only when asked', async () => {
    const RIVAL600 = '1038:1724'
    start(RIVAL600, {})
    await ready(service)
    const maxKeys = async () => {
      const description = (await service.invoke('describe', { device: RIVAL600 })) as Description
      return description.settings.find((setting) => setting.kind === 'buttons')?.maxKeys
    }
    expect(await maxKeys()).toBe(1)
    await service.invoke('setSettings', { untestedCombos: true })
    expect(await maxKeys()).toBe(4)
    await service.invoke('setSettings', { untestedCombos: false })
    expect(await maxKeys()).toBe(1)
  })

  it('steps through profiles on command, by direction and by name', async () => {
    start(RIVAL5, { shell: { tray: true, loginCommand: null, launchCommand: ['/opt/My Apps/rs'] } })
    expect(service.state.app.shell.launch).toBe("'/opt/My Apps/rs'")
    // Asked before rivalcfg answered (the command started the app): it waits.
    const early = (await service.invoke('profileStep', { direction: 'next' })) as ProfileStepResult
    expect(early).toEqual({ switched: [], problems: ['SteelSeries Rival 5 has no profiles yet.'] })

    for (const name of ['Day', 'Night', 'Game']) {
      await service.invoke('profileSave', {
        device: RIVAL5,
        name,
        values: { logo_color: '#101010' },
      })
    }
    await service.invoke('profileActivate', { device: RIVAL5, id: null })
    const step = async (params: object) =>
      ((await service.invoke('profileStep', params)) as ProfileStepResult).switched.map(
        (item) => item.profile,
      )
    // From "no profile": next is the first, and it wraps at both ends.
    expect(await step({ direction: 'next' })).toEqual(['Day'])
    expect(await step({ direction: 'previous' })).toEqual(['Game'])
    expect(await step({ direction: 'next' })).toEqual(['Day'])
    expect(await step({ name: ' night ' })).toEqual(['Night'])
    const list = (await service.invoke('profiles', { device: RIVAL5 })) as ProfilesState
    expect(list.profiles.find((profile) => profile.id === list.activeId)?.name).toBe('Night')
    expect(service.state.external?.profileId).toBe(list.activeId)

    const missing = (await service.invoke('profileStep', { name: 'Nope' })) as ProfileStepResult
    expect(missing.switched).toEqual([])
    expect(missing.problems[0]).toMatch(/no profile named “Nope”/)
    const other = (await service.invoke('profileStep', {
      device: '1038:ffff',
      direction: 'next',
    })) as ProfileStepResult
    expect(other.problems).toEqual(['No mouse is connected.'])
    await expect(service.invoke('profileStep', {})).rejects.toThrow(/which profile/)
  })

  it('sends a whole profile from the tray, unsaved, and refuses one without a left click', async () => {
    const accent = fakeAccent('#9900c3')
    start(RIVAL5, { accentSource: accent.source })
    await ready(service)
    const description = (await service.invoke('describe', { device: RIVAL5 })) as Description
    const buttons = description.settings.find((s) => s.kind === 'buttons')
    if (buttons?.kind !== 'buttons') throw new Error('no button map')

    let list = (await service.invoke('profileSave', {
      device: RIVAL5,
      name: 'Night',
      values: { logo_color: '#220000', sensitivity: [800], not_on_this_mouse: 1 },
    })) as ProfilesState
    const night = list.profiles[0]?.id as string
    await service.invoke('profileActivate', { device: RIVAL5, id: null })

    list = (await service.invoke('profileApply', { device: RIVAL5, id: night })) as ProfilesState
    expect(list.activeId).toBe(night)
    expect(list.last).toMatchObject({ logo_color: '#220000', sensitivity: [800] })
    expect(service.state.external).toMatchObject({
      seq: 1,
      device: RIVAL5,
      profileId: night,
      values: { logo_color: '#220000', sensitivity: [800] },
    })
    expect(service.state.external?.values).not.toHaveProperty('not_on_this_mouse')

    // With colour sync on, the accent colour replaces the profile's zone colours right after.
    await service.invoke('setSettings', { accentSync: true })
    await sent(service, 2)
    await service.invoke('profileApply', { device: RIVAL5, id: night })
    const state = await sent(service, 4)
    expect(state.external).toMatchObject({ profileId: null, values: { logo_color: '#9900c3' } })

    const noLeft = Object.fromEntries(
      Object.keys(buttons.default.map).map((button) => [button, 'disabled']),
    )
    list = (await service.invoke('profileSave', {
      device: RIVAL5,
      name: 'Broken',
      values: { [buttons.name]: { ...buttons.default, map: noLeft } },
    })) as ProfilesState
    const broken = list.profiles.find((profile) => profile.name === 'Broken')?.id as string
    const refusal = await service
      .invoke('profileApply', { device: RIVAL5, id: broken })
      .catch((error: unknown) => error)
    expect(refusal).toBeInstanceOf(BackendError)
    expect((refusal as BackendError).code).toBe('NEEDS_CONFIRM')
    expect(service.state.external?.seq).toBe(4)
    await expect(service.invoke('profileApply', { device: RIVAL5, id: 'gone' })).rejects.toThrow(
      /no longer exists/,
    )
  })
})
