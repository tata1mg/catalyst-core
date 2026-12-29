# PROCESS-003

**Category:** PROCESS

## Message

Generating the offline manifest failed

## Details

The production bundles built, but the step that loads app routes and writes the offline manifest failed.

## Suggested action

Fix the error shown above and rebuild. If the app does not need offline snapshots, set OFFLINE_SNAPSHOTS_ENABLE to false in config/config.json.
