# RivalStudio

A desktop window on top of [rivalcfg](https://github.com/flozz/rivalcfg) for SteelSeries mice:
see the mouse, click a button or a light, change it.

Unofficial. Not affiliated with or endorsed by SteelSeries. All device communication is done by
rivalcfg; RivalStudio only asks it to.

## Requirements

- rivalcfg 4.x installed as a Python package (distro package, `pipx install rivalcfg`, or pip).
  On Linux, run `sudo rivalcfg --update-udev` once so a normal user may configure the mouse.
- Node 22.12+ and pnpm to build.

## Run

```sh
pnpm install
pnpm dev        # the Electron app, against the real mouse
pnpm dev:demo   # the same UI in a browser tab, simulated Rival 5, nothing reaches real hardware
```

`pnpm dev:demo` sets `RIVALSTUDIO_FORCE_DRY=1`, which keeps rivalcfg in its dry-run mode for
the whole session, including after leaving the demo.

## How it works

```
renderer (React)  ──typed operations──▶  core (Node)  ──JSON lines──▶  bridge/rivalstudio_bridge.py
                                                                          └─ import rivalcfg ─▶ mouse
```

- `bridge/` — one Python file, run with the same interpreter rivalcfg is installed for. It
  describes every setting of every supported model, validates values with rivalcfg's own
  command-line parser, and applies them in the order the `rivalcfg` command would.
- `src/core/` — finds rivalcfg, keeps the bridge running, exposes a fixed list of operations.
- `src/main/`, `src/preload/` — the Electron shell (sandboxed renderer, context isolation).
- `src/web/` — the same core behind a loopback-only WebSocket, for the browser dev harness.
- `src/renderer/` — the UI. `devices/` holds the drawings: the Rival 5 has its own, and every
  other family is described in `devices/families.ts` for one shared top-view drawing
  (`MouseDrawing.tsx`). A button is only pointed at when its place is certain; the rest are
  listed under the picture. A family missing from that file gets a plain overview.

A mouse cannot report its settings. What you see on start is what rivalcfg last saved
(`~/.config/rivalcfg/`), or factory defaults when nothing was saved.

## Profiles and restoring lighting

Profiles are named copies of every setting for one mouse, kept in
`~/.config/rivalstudio/profiles.json` (simulated mice keep theirs in memory only). The Profile
menu also exports and imports them as files.

Many mice forget their colours when they lose power. With "Restore lighting when the mouse
connects" on, RivalStudio re-sends the last colours whenever the mouse appears while the app is
running. "Also once at login" adds `~/.config/autostart/rivalstudio-restore.desktop`, which runs
the bridge's `restore` command once at login without opening the app (Linux only). The entry
runs its own copy of the bridge in `~/.local/share/rivalstudio/`, refreshed whenever the app
starts, so it keeps working from an AppImage. Restoring only ever sends lighting and never saves
to the mouse.

## Running in the background, tray icon and colour sync

Settings → Background → "Keep running in the background" shows a tray icon and makes closing the
window hide it instead of quitting, so restoring and colour sync keep working. Left click on the
icon shows or hides the window. Its menu has:

- **Profiles** — the connected mouse's profiles. Picking one sends the whole profile to the mouse
  (buttons included) without saving it to the mouse's memory; "Save to mouse" stays a deliberate
  step in the window. A profile whose button map has no left click is not sent from the tray.
- **Lighting follows KDE's accent colour** — the same switch as in Settings.
- **Quit**.

"Start at login, hidden in the tray" adds `~/.config/autostart/rivalstudio.desktop`, which starts
the app with `--hidden`. It is offered in the AppImage and the Arch package, not in the Flatpak (a
sandboxed app cannot add a login entry on the host) and not in a development run.

"Follow KDE's accent colour" sets every light zone to the desktop's accent colour: when it is
turned on, whenever the colour changes, and whenever a mouse connects (after restoring, so it wins
over restored colours and over a profile's colours). Animated zones get it as a solid colour; the
on-click colour and brightness are left alone. It is sent live and never saved to the mouse. The
colour is read from `~/.config/kdeglobals` (`AccentColor`, else the colour scheme's selection
colour); on other desktops the switch appears only if the desktop portal reports an accent colour.
In the Flatpak a change made while the app runs is taken from the portal, which can be a slightly
different shade until the app restarts.

These preferences are kept in `~/.config/rivalstudio/settings.json`. The tray needs a
StatusNotifier host (Plasma has one); without one, starting RivalStudio again brings the window
back.

## Packages

Releases on GitHub carry an AppImage and a Flatpak bundle:

- **AppImage** — needs rivalcfg installed on the system (see Requirements).
- **Flatpak** — `flatpak install --user RivalStudio-<version>-x86_64.flatpak`. It carries its own
  rivalcfg, but a sandbox cannot install the access rules: the host still needs rivalcfg's udev
  rules (`sudo rivalcfg --update-udev` on a system that has rivalcfg, once). It has access to
  all devices, because Flatpak has no narrower permission for raw HID. "Also once at login" is
  not offered in the Flatpak.

To build them yourself:

```sh
pnpm dist:appimage   # release/RivalStudio-<version>-x86_64.AppImage
pnpm dist:flatpak    # release/RivalStudio-<version>-x86_64.flatpak (needs flatpak-builder)
pnpm dist:pacman     # release/rivalstudio-<version>-1-x86_64.pkg.tar.zst (needs makepkg)
```

The pacman package installs with `sudo pacman -U release/rivalstudio-*.pkg.tar.zst`; it puts the
app in `/opt/RivalStudio` and adds a `rivalstudio` command and a menu entry.

## Releasing

Commits follow [Conventional Commits](https://www.conventionalcommits.org). On every push to
`main`, release-please opens or updates a release pull request with the next version and the
changelog. Merging it tags the version and creates the GitHub release, and the same workflow
attaches the AppImage and the Flatpak. Nothing is published anywhere else.

The icon is `build/icon.svg`; after changing it, re-render `build/icons/` with `rsvg-convert`.

## Checks

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

The tests run rivalcfg in dry-run mode only. `bridge/test_bridge.py` checks, for all models,
that what the app sends is byte-for-byte what the `rivalcfg` command sends.
