# Features in detail

## Saving

Edits are a draft. Live preview sends colours and sensitivity to the mouse as you edit, but never
button maps. **Save to mouse** writes everything to the mouse's memory.

## Profiles

A profile is a named copy of every setting for one mouse. The Profile menu saves, loads, exports
and imports them. They are stored in `~/.config/rivalstudio/profiles.json`.

## Restoring lighting

Some mice forget their colours when they lose power.

- **Restore lighting when the mouse connects** re-sends the last colours whenever the mouse
  appears while RivalStudio is running.
- **Also once at login** adds `~/.config/autostart/rivalstudio-restore.desktop`, which re-sends
  them at login without opening the app. Not available in the Flatpak.

Restoring only sends lighting and never saves to the mouse.

## Background and tray

**Settings → Keep running in the background** shows a tray icon. Closing the window then hides it
instead of quitting. Left click on the icon shows or hides the window.

Tray menu:

- **Profiles** — sends the chosen profile to the mouse, buttons included, without saving it to
  the mouse's memory. A profile with no left click on any button is not sent; load it in the
  window instead.
- **Lighting follows KDE's accent colour** — same switch as in Settings.
- **Quit**

**Start at login, hidden in the tray** adds `~/.config/autostart/rivalstudio.desktop`. Available
in the AppImage and the Arch package, not in the Flatpak.

Without a system tray, starting RivalStudio again brings the window back.

## Follow KDE's accent colour

Sets every light zone to the desktop's accent colour when turned on, when the colour changes and
when a mouse connects. It is never saved to the mouse.

- Animated zones get the colour as a solid colour.
- The on-click colour and brightness are left alone.
- It wins over restored colours and over a profile's colours.
- The colour comes from `~/.config/kdeglobals`. On other desktops the switch appears only if the
  desktop reports an accent colour.
- In the Flatpak, a change made while the app runs can be a slightly different shade until the
  app restarts.

## Files

| File                                              | Contents                                     |
| ------------------------------------------------- | -------------------------------------------- |
| `~/.config/rivalstudio/profiles.json`             | Profiles and last-sent lighting              |
| `~/.config/rivalstudio/settings.json`             | Background, start hidden, colour sync        |
| `~/.config/autostart/rivalstudio.desktop`         | Start at login                               |
| `~/.config/autostart/rivalstudio-restore.desktop` | Restore lighting at login                    |
| `~/.local/share/rivalstudio/`                     | Copy of the bridge used by the restore entry |
