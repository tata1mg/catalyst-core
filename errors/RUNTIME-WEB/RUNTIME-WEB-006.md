# RUNTIME-WEB-006

**Category:** RUNTIME-WEB

## Message

Unhandled promise rejection in the server

## Details

A promise rejected and nothing handled the rejection. The server keeps running. This may originate from app code, a third-party dependency, or catalyst-core itself — see the cause above for the actual error.

## Suggested action

Await the promise inside a try/catch, or add a .catch() to it. The location above points at where it was rejected.
