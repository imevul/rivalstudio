import { Crosshair, Info, type LucideIcon, Mouse, Settings } from 'lucide-react'
import { type Page, useStore } from '../store/device-store'

const PAGES: { id: Page; label: string; hint: string; icon: LucideIcon; bottom?: boolean }[] = [
  { id: 'device', label: 'Mouse', hint: 'Buttons, lighting and sensitivity', icon: Mouse },
  { id: 'test', label: 'Test', hint: 'See what the mouse sends', icon: Crosshair },
  { id: 'settings', label: 'Settings', hint: 'App preferences', icon: Settings, bottom: true },
  { id: 'about', label: 'About', hint: 'Version and credits', icon: Info },
]

/** Page navigation: icons only when collapsed, icons and names when open. */
export function Sidebar() {
  const page = useStore((s) => s.page)
  const open = useStore((s) => s.sidebarOpen)
  const setPage = useStore((s) => s.setPage)

  return (
    <nav
      id="sidebar"
      aria-label="Pages"
      className={`flex shrink-0 flex-col gap-1 border-line border-r bg-panel p-2 transition-[width] duration-150 ${
        open ? 'w-44' : 'w-[3.25rem]'
      }`}
    >
      {PAGES.map((item) => {
        const Icon = item.icon
        const current = page === item.id
        return (
          <button
            key={item.id}
            type="button"
            aria-current={current ? 'page' : undefined}
            aria-label={item.label}
            title={open ? item.hint : item.label}
            onClick={() => setPage(item.id)}
            className={`flex h-9 items-center gap-3 overflow-hidden rounded-lg px-2.5 font-medium ${
              item.bottom ? 'mt-auto' : ''
            } ${
              current
                ? 'bg-hover text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]'
                : 'text-muted hover:bg-raised hover:text-ink'
            }`}
          >
            <Icon size={17} className={`shrink-0 ${current ? 'text-accent' : ''}`} />
            {open && <span className="truncate">{item.label}</span>}
          </button>
        )
      })}
    </nav>
  )
}
