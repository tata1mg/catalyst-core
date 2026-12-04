# AUDIT-002

**Category:** AUDIT

## Message

A child route's absolute path is not under its parent's path

## Details

React Router requires an absolute child path to start with the full path of its parent routes. It checks every route each time it matches a URL, and Catalyst matches on every server request, so every page fails, not just this route.

## Suggested action

Write the child path relative to its parent ("settings", not "/settings"), or start it with the parent's full path.
