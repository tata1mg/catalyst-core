# Theme

A reader can switch between dark and light. The choice applies on the first frame of every later page load, with no flash of the other theme.

## Sub-features

- `theme-default` starts in dark when nothing is stored.
- `theme-toggle` flips `html[data-theme]` between `dark` and `light`.
- `theme-persist` stores the choice in `localStorage['catalyst-hub.theme']` and reapplies it before paint after a reload.

## How to get to it (user POV)

- Click the sun or moon button (accessible name `Toggle dark mode`) at the right of the navbar.

## Driving it with verify-docs

Preconditions:

- `$V doctor` passes.
- The run uses a fresh browser context, so nothing is stored yet.

- **Default.** Run `$V drive theme`. `theme.json` has `initial: "dark"`.
- **Toggle.** The recipe clicks `Toggle dark mode` and records `toggled: "light"`.
- **Persist.** The recipe reloads the page and records `afterReload: "light"` and `stored: "light"`, with `violations: []`.
- **Proof.** `theme-before.png` is dark and `theme-after-reload.png` is light.

## Gotchas

- The pre-paint bootstrap script sets the theme. If a CSP change blocks it, the page still renders, but every reload falls back to dark. `afterReload` catches that and a single toggle wouldn't.
- Inside the Companion native shell, `html[data-shell="app"]` hides parts of the navbar. Headless Chrome is always the web shell.
- Two recipes that share a context would share localStorage. Every recipe opens its own context.
