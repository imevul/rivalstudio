/**
 * The tray icon: show or hide the window, switch profiles, toggle colour sync, quit.
 * It only reads state and runs operations; everything it does goes through the core.
 */
import { Menu, type MenuItemConstructorOptions, nativeImage, Tray } from 'electron'
import type { RivalService } from '../core/service'
import { type ProfilesState, ProfilesStateSchema, type ServiceState } from '../shared/protocol'

export interface TrayHost {
  service: RivalService
  icon: string
  /** Show the window, or hide it when it is in front. */
  toggleWindow(): void
  showWindow(): void
  quit(): void
  /** A profile could not be sent from the tray. */
  onProfileError(error: unknown): void
}

export class AppTray {
  private tray: Tray | null = null
  private stop: (() => void) | null = null

  constructor(private readonly host: TrayHost) {}

  get shown() {
    return this.tray !== null
  }

  show() {
    if (this.tray) return
    this.tray = new Tray(nativeImage.createFromPath(this.host.icon))
    this.tray.on('click', () => this.host.toggleWindow())
    this.stop = this.host.service.subscribe((state) => this.render(state))
    this.render(this.host.service.state)
  }

  hide() {
    this.stop?.()
    this.stop = null
    this.tray?.destroy()
    this.tray = null
  }

  /** The Profiles submenu, and the mice with their active profile for the tooltip. */
  private async profileItems(
    state: ServiceState,
  ): Promise<{ items: MenuItemConstructorOptions[]; names: string }> {
    const devices = state.phase === 'ready' ? state.devices : []
    if (devices.length === 0) {
      return { items: [{ label: 'No mouse connected', enabled: false }], names: '' }
    }
    const { service } = this.host
    const lists = await Promise.all(
      devices.map(async (device) => {
        let list: ProfilesState | null = null
        try {
          list = ProfilesStateSchema.parse(await service.invoke('profiles', { device: device.id }))
        } catch {
          // Shown as having no profiles.
        }
        const items: MenuItemConstructorOptions[] =
          list && list.profiles.length > 0
            ? list.profiles.map((profile) => ({
                label: profile.name,
                type: 'radio' as const,
                checked: profile.id === list.activeId,
                click: () => {
                  service
                    .invoke('profileApply', { device: device.id, id: profile.id })
                    .catch((error: unknown) => {
                      this.host.onProfileError(error)
                      // The radio mark moved on its own; put it back.
                      this.render(service.state)
                    })
                },
              }))
            : [{ label: 'No profiles yet', enabled: false }]
        const active = list?.profiles.find((profile) => profile.id === list.activeId)?.name
        return { device, items, active }
      }),
    )
    const [single] = lists
    const names = lists
      .map(({ device, active }) => (active ? `${device.name} · ${active}` : device.name))
      .join(', ')
    if (lists.length === 1 && single) return { items: single.items, names }
    return {
      items: lists.map(({ device, items }) => ({ label: device.name, submenu: items })),
      names,
    }
  }

  private latest = 0

  private render(state: ServiceState) {
    const turn = ++this.latest
    void this.profileItems(state).then((profiles) => {
      if (!this.tray || turn !== this.latest) return
      this.tray.setToolTip(`RivalStudio — ${profiles.names || 'no mouse'}`)
      const { service } = this.host
      const items: MenuItemConstructorOptions[] = [
        { label: 'Open RivalStudio', click: () => this.host.showWindow() },
        { type: 'separator' },
        { label: 'Profiles', submenu: profiles.items },
      ]
      if (state.app.accent.available) {
        items.push({
          label: "Lighting follows KDE's accent colour",
          type: 'checkbox',
          checked: state.app.settings.accentSync,
          click: (item) => {
            void service.invoke('setSettings', { accentSync: item.checked }).catch(() => {})
          },
        })
      }
      items.push({ type: 'separator' }, { label: 'Quit', click: () => this.host.quit() })
      this.tray.setContextMenu(Menu.buildFromTemplate(items))
    })
  }
}
