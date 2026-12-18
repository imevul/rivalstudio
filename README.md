# RivalStudio

A desktop app for setting up SteelSeries mice on Linux. See the mouse, click a button or a light,
change it.

![RivalStudio editing the lighting of a Rival 5](docs/screenshot.png)

RivalStudio is a window on top of [rivalcfg](https://github.com/flozz/rivalcfg), which does all
the talking to the mouse. Unofficial; not affiliated with or endorsed by SteelSeries.

## Features

- **Buttons** — remap every button, including keyboard keys and multimedia keys. On the Rival 5,
  a button can send a key combination such as Ctrl+Shift+F12.
- **Lighting** — colour each light zone, or several at once; edit gradients on mice that have them.
- **Sensitivity** — DPI steps and polling rate.
- **Live preview** — colours and sensitivity change on the mouse as you edit. Nothing is written
  to the mouse's memory until you press **Save to mouse**.
- **Profiles** — named sets of settings per mouse, with import and export.
- **Restore lighting** — re-send colours when the mouse reconnects, for mice that forget them.
- **Tray icon** — keep running in the background and switch profiles from the tray, or from a
  mouse button through a desktop shortcut, or from a game launcher when a game starts.
- **Follow KDE's accent colour** — the mouse lighting tracks your desktop's accent colour.
- **Test page** — check buttons, wheel and polling rate.

## Install

Download from the [latest release](https://github.com/imevul/rivalstudio/releases/latest).

**AppImage** — make it executable and run it. Needs rivalcfg installed (see below).

**Flatpak** — includes its own rivalcfg:

```sh
flatpak install --user RivalStudio-<version>-x86_64.flatpak
```

**Arch Linux** — needs rivalcfg installed (see below):

```sh
sudo pacman -U rivalstudio-<version>-1-x86_64.pkg.tar.zst
```

### rivalcfg and device access

Install rivalcfg 4.x from your distribution, or with `pipx install rivalcfg`. Then let normal
users configure the mouse, once:

```sh
sudo rivalcfg --update-udev
```

The Flatpak needs this step on the host too. Replug the mouse afterwards.

## Supported mice

Every mouse rivalcfg supports: the Rival, Sensei, Aerox, Prime, Kinzu and Kana families, about
75 models. Only the Rival 5 has been tested on real hardware; the others are driven the same way
but are unverified. Mice without a detailed drawing list their buttons under a simpler picture.

## Good to know

- A mouse cannot report its settings. RivalStudio shows what rivalcfg last saved, or factory
  defaults.
- The Flatpak has access to all devices (Flatpak has no narrower permission for a mouse like
  this) and cannot start itself at login.
- The tray icon needs a desktop with a system tray, such as KDE Plasma.

## More

- [Features in detail](docs/features.md) — profiles, restoring, tray, colour sync
- [How it works](docs/architecture.md)
- [Development, packaging and releasing](docs/development.md)

## Licence

[MIT](LICENSE). rivalcfg and the other bundled components keep their own licences.
