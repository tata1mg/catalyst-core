# AUDIT-003

**Category:** AUDIT

## Message

A serverFetcher calls a URLSearchParams method on searchParams, which is a plain object on the server

## Details

On the server Catalyst passes Express's req.query as searchParams: a plain object with no get(), has() or getAll(). The call throws a TypeError, so the route's server-side data is always an error. In the browser clientFetcher gets a URLSearchParams, which is why the same code works there.

## Suggested action

In serverFetcher read the value as searchParams.name or searchParams["name"]. Keep searchParams.get() for clientFetcher.
