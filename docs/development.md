# Development

Needs Node 22.12+, pnpm, and rivalcfg 4.x as a Python package.

```sh
pnpm install
pnpm dev        # the desktop app, against the real mouse
pnpm dev:demo   # the UI in a browser tab with a simulated Rival 5
```

`RIVALSTUDIO_PYTHON` points the app at a specific Python that has rivalcfg.

## Checks

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

Tests run rivalcfg in dry-run mode only. `bridge/test_bridge.py` checks, for all models, that
what the app sends is byte-for-byte what the `rivalcfg` command sends.

## Packages

```sh
pnpm dist:appimage   # release/RivalStudio-<version>-x86_64.AppImage
pnpm dist:flatpak    # release/RivalStudio-<version>-x86_64.flatpak (needs flatpak-builder)
pnpm dist:pacman     # release/rivalstudio-<version>-1-x86_64.pkg.tar.zst (needs makepkg)
```

Install the pacman package with `sudo pacman -U release/rivalstudio-*.pkg.tar.zst`. It puts the
app in `/opt/RivalStudio` and adds a `rivalstudio` command and a menu entry.

The icon is `build/icon.svg`. After changing it, re-render `build/icons/` with `rsvg-convert`.

## Releasing

Commits follow [Conventional Commits](https://www.conventionalcommits.org). On every push to
`main`, release-please opens or updates a release pull request with the next version and the
changelog. Merging it tags the version, creates the GitHub release and attaches the AppImage, the
Flatpak and the pacman package. Nothing is published anywhere else.

CI builds the pacman package with makepkg in an `archlinux:base-devel` container.
