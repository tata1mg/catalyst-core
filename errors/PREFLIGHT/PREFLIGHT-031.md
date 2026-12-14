# PREFLIGHT-031

**Category:** PREFLIGHT

## Message

This app does not declare Vite in package.json.

## Details

catalyst-core runs on the Vite your app installs, so the app has to choose one.

## Suggested action

Declare a supported pair of Vite and @vitejs/plugin-react in the app's package.json.
