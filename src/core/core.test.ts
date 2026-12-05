import { describe, expect, it } from 'vitest'
import { shellQuote } from '../shared/shell'
import { isTrustedRequest } from '../web/server'
import { parseShebang, searchDirs } from './locate-rivalcfg'

describe('parseShebang', () => {
  it('reads a direct interpreter', () => {
    expect(parseShebang('#!/usr/bin/python')).toEqual(['/usr/bin/python'])
  })
  it('unwraps env', () => {
    expect(parseShebang('#!/usr/bin/env python3')).toEqual(['python3'])
    expect(parseShebang('#!/usr/bin/env -S python3 -u')).toEqual(['python3', '-u'])
  })
  it('ignores non-scripts', () => {
    expect(parseShebang('import sys')).toBeNull()
    expect(parseShebang('#!')).toBeNull()
  })
})

describe('searchDirs', () => {
  it('adds the usual places a launcher-started app would miss', () => {
    const dirs = searchDirs({ PATH: '/opt/x' }, 'linux', '/home/u')
    expect(dirs[0]).toBe('/opt/x')
    expect(dirs).toContain('/home/u/.local/bin')
    expect(dirs).toContain('/usr/bin')
  })
})

describe('shellQuote', () => {
  it('leaves plain words alone and quotes the rest', () => {
    expect(shellQuote(['rivalcfg', '-s', '800,1600'])).toBe('rivalcfg -s 800,1600')
    expect(shellQuote(['rivalcfg', '-c', '#ff00ff'])).toBe("rivalcfg -c '#ff00ff'")
    expect(shellQuote(['a', "it's (x)"])).toBe(`a 'it'\\''s (x)'`)
  })
})

describe('isTrustedRequest', () => {
  const ok = { host: '127.0.0.1:5183', origin: 'http://127.0.0.1:5183' }
  it('accepts our own page', () => {
    expect(isTrustedRequest(ok, '127.0.0.1')).toBe(true)
    expect(isTrustedRequest({ host: 'localhost:1', origin: 'http://localhost:1' })).toBe(true)
  })
  it('rejects other origins, rebinding hosts and remote peers', () => {
    expect(isTrustedRequest({ ...ok, origin: 'https://evil.example' })).toBe(false)
    expect(isTrustedRequest({ host: 'evil.example', origin: 'http://evil.example' })).toBe(false)
    expect(isTrustedRequest({ host: ok.host })).toBe(false)
    expect(isTrustedRequest(ok, '192.168.1.20')).toBe(false)
  })
})
