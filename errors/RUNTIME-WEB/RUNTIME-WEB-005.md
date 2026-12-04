# RUNTIME-WEB-005

**Category:** RUNTIME-WEB

## Message

Uncaught exception in the server

## Details

An error was thrown outside any request Catalyst was handling, for example in a timer, an event handler or a callback, and nothing caught it. The server keeps running. This may originate from app code, a third-party dependency, or catalyst-core itself — see the cause above for the actual error.

## Suggested action

Catch the error where it is thrown. The location above points at it.
