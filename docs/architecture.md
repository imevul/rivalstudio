# How it works

```
renderer (React)  ──typed operations──▶  core (Node)  ──JSON lines──▶  bridge/rivalstudio_bridge.py
                                                                          └─ import rivalcfg ─▶ mouse
```

| Path                        | Role                                                                                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bridge/`                   | One Python file, run with the interpreter rivalcfg is installed for. Describes every setting of every model, validates values with rivalcfg's own command-line parser, and applies them in the order the `rivalcfg` command would. |
| `src/core/`                 | Finds rivalcfg, keeps the bridge running, and exposes a fixed list of operations. Also profiles, app settings, colour sync and login entries. No Electron imports.                                                                 |
| `src/shared/`               | The operation list and its schemas, used by both sides.                                                                                                                                                                            |
| `src/main/`, `src/preload/` | The Electron shell: sandboxed renderer, context isolation, tray.                                                                                                                                                                   |
| `src/web/`                  | The same core behind a loopback-only WebSocket, for running the UI in a browser.                                                                                                                                                   |
| `src/renderer/`             | The UI.                                                                                                                                                                                                                            |

## Key combinations

rivalcfg writes one key into each button's 5-byte slot. For a mapping that holds a combination,
the bridge takes rivalcfg's own packet, fills that button's slot with every key (the firmware
turns modifier keys into modifier bits), and writes it with rivalcfg's write call. A mapping
without combinations goes through rivalcfg unchanged. The models this is allowed on are listed
in `COMBO_KEYS` in the bridge; add one only after checking it on the real mouse. The
"untested mice" setting lifts the list for every model whose slots have room.

## Drawings

`src/renderer/devices/` holds the mouse drawings. The Rival 5 has its own. Every other family is
described in `families.ts` and rendered by one shared top-view drawing (`MouseDrawing.tsx`). A
button is pointed at only when its place is certain; the rest are listed under the picture. A
family missing from `families.ts` gets a plain overview.

## State

A mouse cannot report its settings. On start the app shows what rivalcfg last saved
(`~/.config/rivalcfg/`), or factory defaults. The UI tracks three copies: saved (in the mouse's
memory), applied (sent live) and draft (being edited).

## Simulation

`RIVALSTUDIO_DEMO=<vid:pid>` simulates a mouse. `RIVALSTUDIO_FORCE_DRY=1` keeps rivalcfg in
dry-run mode for the whole session, so nothing can reach real hardware.

## Flatpak

The Flatpak bundles rivalcfg, because a sandbox cannot use the host's. It still needs rivalcfg's
udev rules on the host. Colour sync reads `kdeglobals` read-only; the tray uses the
StatusNotifier watcher.
