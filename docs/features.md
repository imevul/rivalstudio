# Features in detail

## Saving

Edits are a draft. Live preview sends colours and sensitivity to the mouse as you edit, but never
button maps. **Save to mouse** writes everything to the mouse's memory.

## Key combinations

On the Rival 5 a button can send up to four keys at once, for example Ctrl+Shift+F12. The
combination is stored in the mouse like any other mapping and works without RivalStudio running.

In **Buttons → Keyboard**, press **Press keys to assign**:

- A plain key is assigned at once.
- Hold modifiers and press a key: assigned when the key goes down (Ctrl+Shift+F12).
- Press and release modifiers alone: assigned when all are released (Ctrl, or Ctrl+Shift).
- Esc cancels.

If the desktop takes a combination before RivalStudio sees it, build it with the modifier
buttons and the key list underneath.

Limits:

- Only the Rival 5 has been checked on real hardware, so other models stay at one key per button
  unless you turn on **Settings → Experimental → Key combinations on untested mice**. Try it
  without saving to the mouse, and report what your model does.
- rivalcfg has no syntax for combinations, so "Copy as rivalcfg command" is not available for a
  mapping that holds one.

Buttons are tagged with rivalcfg's own numbers (`B8`) on the drawing, in the Buttons list and on
the Test page.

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

## Switching profiles from a mouse button

Profiles live in RivalStudio, not in the mouse, so a button switches them through the desktop:

1. Turn on **Keep running in the background**.
2. Set a mouse button to a spare key such as F13 (F13–F24 exist on no keyboard).
3. In your desktop's shortcut settings, give that key a command (KDE: System Settings →
   Shortcuts → Add New → Command):

```sh
rivalstudio --next-profile
rivalstudio --previous-profile
rivalstudio --profile="Night"
```

Settings shows these with the right path for your install; for the Flatpak the command starts
with `flatpak run io.github.imevul.RivalStudio`.

- The profile is sent without saving it to the mouse, as from the tray, and takes a moment to
  arrive.
- Next and previous follow the order of the Profile menu and wrap around.
- With several mice connected, each one that has profiles is switched.
- A profile with no left click on any button is not sent.
- Keep the switching button the same in every profile, or it is gone after the first switch.
- A notification names the new profile; it can be turned off in Settings.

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
