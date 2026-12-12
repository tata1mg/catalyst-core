# PREFLIGHT-030

**Category:** PREFLIGHT

## Message

A config.json key looks like a misspelt Catalyst key

## Details

Catalyst reads each config.json key by its exact, case-sensitive name, so a misspelt key does nothing and Catalyst behaves as if the key it meant were not set: a CSP_NONCE_ENABLED of true leaves CSP nonces off.

## Suggested action

Rename the key to the Catalyst key it was meant to be.
