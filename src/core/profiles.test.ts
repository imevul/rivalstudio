import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProfilesState, ServiceState } from '../shared/protocol'
import { autostartFile, desktopEntry, desktopQuote, loginBridgeFile } from './autostart'
import { configDir, ProfileStore } from './profile-store'
import { RivalService } from './service'

const bridgePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../bridge/rivalstudio_bridge.py',
)
const DEVICE = '1038:183c'
const folder = () => mkdtempSync(join(tmpdir(), 'rivalstudio-test-'))

describe('ProfileStore', () => {
  it('keeps profiles across reloads and refuses duplicate names', () => {
    const file = join(folder(), 'nested', 'profiles.json')
    const store = new ProfileStore(file)
    const work = store.save(DEVICE, { name: ' Work ', values: { logo_color: '#00ff00' } })
    expect(work.name).toBe('Work')
    expect(() => store.save(DEVICE, { name: 'work', values: {} })).toThrow(/already/)
    store.save(DEVICE, { id: work.id, name: 'Work', values: { logo_color: '#0000ff' } })
    store.setRestore(DEVICE, true)
    store.remember(DEVICE, { z2_color: '#112233' })

    const again = new ProfileStore(file).entry(DEVICE)
    expect(again.profiles).toHaveLength(1)
    expect(again.profiles[0]?.values).toEqual({ logo_color: '#0000ff' })
    expect(again.activeId).toBe(work.id)
    expect(again.restoreOnConnect).toBe(true)
    expect(again.last).toEqual({ z2_color: '#112233' })

    store.delete(DEVICE, work.id)
    expect(new ProfileStore(file).entry(DEVICE).activeId).toBeNull()
  })

  it('sets an unreadable file aside instead of overwriting it', () => {
    const file = join(folder(), 'profiles.json')
    writeFileSync(file, '{ not json')
    const store = new ProfileStore(file)
    expect(store.entry(DEVICE).profiles).toEqual([])
    expect(readFileSync(`${file}.unreadable`, 'utf8')).toBe('{ not json')
  })

  it('writes nothing when it is memory-only', () => {
    const store = new ProfileStore(null)
    store.save(DEVICE, { name: 'A', values: {} })
    expect(store.entry(DEVICE).profiles).toHaveLength(1)
  })
})

describe('paths and autostart entry', () => {
  it('follows each platform', () => {
    expect(configDir({ XDG_CONFIG_HOME: '/x' }, 'linux', '/home/u')).toBe('/x/rivalstudio')
    expect(configDir({}, 'linux', '/home/u')).toBe('/home/u/.config/rivalstudio')
    expect(configDir({}, 'darwin', '/Users/u')).toContain('Application Support')
  })
  it('quotes the command for a desktop entry', () => {
    expect(desktopQuote('/a b/$x')).toBe('"/a b/\\$x"')
    const entry = desktopEntry(['/usr/bin/python'], '/opt/app/bridge.py', '/home/u/.config/p.json')
    expect(entry).toContain(
      'Exec="/usr/bin/python" "/opt/app/bridge.py" "restore" "--file" "/home/u/.config/p.json"',
    )
  })
})

describe('RivalService profiles (dry run)', () => {
  let service: RivalService
  afterEach(() => service?.stop())

  const ready = (target: RivalService) =>
    new Promise<void>((resolve, reject) => {
      const check = (state: ServiceState) => {
        if (state.phase === 'ready') resolve()
        else if (state.phase !== 'starting') reject(new Error(JSON.stringify(state)))
      }
      target.subscribe(check)
      check(target.state)
    })

  it('saves profiles, remembers what was sent, and restores it on connect', async () => {
    const home = folder()
    const profilesFile = join(home, 'profiles.json')
    // The XDG folders point at a temp folder: the real autostart and data folders are never touched.
    const env = {
      ...process.env,
      RIVALSTUDIO_FORCE_DRY: '1',
      RIVALSTUDIO_DEMO: DEVICE,
      XDG_CONFIG_HOME: home,
      XDG_DATA_HOME: join(home, 'data'),
    }
    service = new RivalService({ bridgePath, env, profilesFile })
    void service.start()
    await ready(service)

    let state = (await service.invoke('profileSave', {
      device: DEVICE,
      name: 'Night',
      values: { logo_color: '#220000' },
    })) as ProfilesState
    expect(state.profiles.map((profile) => profile.name)).toEqual(['Night'])
    expect(state.persistent).toBe(true)

    await service.invoke('apply', {
      device: DEVICE,
      values: { logo_color: '#00ff00', sensitivity: [800], rainbow_effect: true },
      save: false,
    })
    state = (await service.invoke('setRestore', { device: DEVICE, enabled: true })) as ProfilesState
    expect(state.last).toEqual({ logo_color: '#00ff00', sensitivity: [800] })

    state = (await service.invoke('setAutostart', {
      device: DEVICE,
      enabled: true,
    })) as ProfilesState
    expect(state.autostart).toEqual({ supported: true, enabled: true })
    expect(readFileSync(autostartFile(env), 'utf8')).toContain(
      `"restore" "--file" "${profilesFile}"`,
    )
    // The entry runs its own copy of the bridge, not a file inside the app.
    expect(readFileSync(autostartFile(env), 'utf8')).toContain(`"${loginBridgeFile(env)}"`)
    expect(readFileSync(loginBridgeFile(env), 'utf8')).toBe(readFileSync(bridgePath, 'utf8'))
    state = (await service.invoke('setAutostart', {
      device: DEVICE,
      enabled: false,
    })) as ProfilesState
    expect(existsSync(autostartFile(env))).toBe(false)
    service.stop()

    // A new session: the mouse "connects" and gets its lighting back, and only its lighting.
    const restored = new Promise<{ device: string; result: unknown }>((resolve) => {
      service = new RivalService({
        bridgePath,
        env,
        profilesFile,
        onRestore: (device, result) => resolve({ device, result }),
      })
    })
    void service.start()
    expect(await restored).toEqual({
      device: DEVICE,
      result: { applied: ['logo_color'], skipped: [] },
    })
  })

  it('keeps simulated mice out of the real profile file', async () => {
    const env = { ...process.env, RIVALSTUDIO_FORCE_DRY: '1', RIVALSTUDIO_DEMO: DEVICE }
    service = new RivalService({ bridgePath, env })
    void service.start()
    await ready(service)
    const state = (await service.invoke('profileSave', {
      device: DEVICE,
      name: 'Temp',
      values: {},
    })) as ProfilesState
    expect(state.persistent).toBe(false)
    expect(state.autostart.supported).toBe(false)
    await expect(
      service.invoke('setAutostart', { device: DEVICE, enabled: true }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED' })
  })
})
