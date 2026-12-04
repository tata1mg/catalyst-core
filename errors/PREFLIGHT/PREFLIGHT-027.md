# PREFLIGHT-027

**Category:** PREFLIGHT

## Message

A config.json key holds a value of the wrong type

## Details

Catalyst copies config.json into process.env without checking types, so a wrong value fails later: a port or host the server cannot listen on, a build folder path.join() rejects, or a feature flag written as the string "true" that leaves the feature off.

## Suggested action

Give the key a value of the type the Configuration API reference lists for it.
