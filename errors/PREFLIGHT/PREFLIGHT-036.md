# PREFLIGHT-036

**Category:** PREFLIGHT

## Message

The app and catalyst-core resolve different Vite versions.

## Details

Vite plugins may load the app's own Vite while catalyst-core loads another version.

## Suggested action

Run one Vite: install vite where catalyst-core is installed, and in a workspace give every app the Vite at the workspace root.
