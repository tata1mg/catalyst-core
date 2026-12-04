# PREFLIGHT-028

**Category:** PREFLIGHT

## Message

A config.json key replaces a value already set in the environment

## Details

When Catalyst starts, builds or serves, it copies every config.json key into process.env and overwrites what the shell or hosting platform already set there, so the environment's value never reaches the app (issue #296). Only KEY=value arguments after the command win over config.json.

## Suggested action

Remove the key from config.json to use the environment's value, or pass KEY=value after the command to override config.json for one run.
