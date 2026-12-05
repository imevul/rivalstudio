import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { ServiceState } from '../shared/protocol'
import { RivalService } from './service'

const bridgePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../bridge/rivalstudio_bridge.py',
)

// Every service here is forced into rivalcfg's dry-run mode: no test can reach a real mouse.
const env = { ...process.env, RIVALSTUDIO_FORCE_DRY: '1', RIVALSTUDIO_DEMO: '1038:183c' }

function ready(service: RivalService) {
  return new Promise<Extract<ServiceState, { phase: 'ready' }>>((resolve, reject) => {
    const check = (state: ServiceState) => {
      if (state.phase === 'ready') resolve(state)
      else if (state.phase !== 'starting') reject(new Error(JSON.stringify(state)))
    }
    service.subscribe(check)
    check(service.state)
  })
}

describe('RivalService (dry run)', () => {
  let service: RivalService
  afterEach(() => service?.stop())

  it('starts, lists the demo device and applies settings', async () => {
    service = new RivalService({ bridgePath, env })
    void service.start()
    const state = await ready(service)
    expect(state.hello.dryRun).toBe(true)
    expect(state.demo).toBe('1038:183c')
    expect(state.devices.map((device) => device.id)).toEqual(['1038:183c'])

    const description = (await service.invoke('describe', { device: '1038:183c' })) as {
      settings: { name: string }[]
    }
    expect(description.settings.map((setting) => setting.name)).toContain('buttons_mapping')

    const applied = await service.invoke('apply', {
      device: '1038:183c',
      values: { wheel_color: '#00ff00' },
      save: false,
    })
    expect(applied).toEqual({ applied: ['wheel_color'], errors: [], saved: false })

    const command = (await service.invoke('command', {
      device: '1038:183c',
      values: { sensitivity: [800, 1600] },
      save: true,
    })) as { argv: string[] }
    expect(command.argv).toEqual(['rivalcfg', '--sensitivity', '800,1600'])
  })

  it('refuses operations and parameters outside the fixed list', async () => {
    service = new RivalService({ bridgePath, env })
    void service.start()
    await ready(service)
    await expect(service.invoke('eval', {})).rejects.toMatchObject({ code: 'UNKNOWN_OPERATION' })
    await expect(service.invoke('describe', { device: '../etc' })).rejects.toThrow()
    await expect(service.invoke('describe', { device: '1038:ffff' })).rejects.toMatchObject({
      code: 'UNSUPPORTED_DEVICE',
    })
  })

  it('stays simulated with no device when demo is switched off under FORCE_DRY', async () => {
    service = new RivalService({ bridgePath, env })
    void service.start()
    await ready(service)
    await service.invoke('setDemo', { device: null })
    const state = await ready(service)
    expect(state.hello.dryRun).toBe(true)
    expect(state.devices).toEqual([])
  })
})
