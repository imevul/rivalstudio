import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { useStore } from '../store/device-store'
import { Facts, PageFrame, Section } from './Page'

// A dev server started before the build constant existed has no value for it.
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'development build'

export function AboutPage() {
  const service = useStore((s) => s.service)
  const description = useStore((s) => s.description)
  const status = useStore((s) => s.status)
  const hello = service.phase === 'ready' ? service.hello : null
  const [copied, setCopied] = useState(false)
  const shell = window.rivalstudio ? 'Desktop app' : 'Browser'

  const rows: [string, string][] = [
    ['RivalStudio', VERSION],
    ['Running as', shell],
    ['rivalcfg', hello ? hello.rivalcfg.version : 'not found'],
    ['Python', hello ? hello.python.version : '—'],
    ['Platform', hello ? hello.platform : navigator.platform],
    ['Mouse', description ? `${description.device.name} (${description.device.id})` : 'none'],
    ...(status?.firmware ? ([['Firmware', status.firmware]] as [string, string][]) : []),
    ...(service.phase === 'ready' && service.demo
      ? ([['Mode', 'Simulated']] as [string, string][])
      : []),
  ]

  const copy = async () => {
    const text = rows.map(([name, value]) => `${name}: ${value}`).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <PageFrame title="About">
      <Section title="RivalStudio">
        <p className="max-w-2xl">
          A window on top of rivalcfg for setting up SteelSeries mice: button maps, lighting and
          sensitivity, with a picture of the mouse that shows what is set.
        </p>
        <p className="max-w-2xl text-muted">
          RivalStudio is an unofficial project. It is not made by, affiliated with or endorsed by
          SteelSeries. Everything that reaches the mouse is sent by{' '}
          <span className="selectable text-ink">rivalcfg</span> (github.com/flozz/rivalcfg), an open
          source tool by Fabien Loison and contributors.
        </p>
      </Section>

      <Section
        title="Details"
        aside={
          <button type="button" className="btn btn-sm" onClick={() => void copy()}>
            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
          </button>
        }
      >
        <Facts rows={rows} />
        <p className="text-faint text-xs">Useful to include when you report a problem.</p>
      </Section>
    </PageFrame>
  )
}
