# PREFLIGHT-023

**Category:** PREFLIGHT

## Message

This Node.js version is outside the range catalyst-core supports

## Details

catalyst-core declares the Node.js versions it runs on in the engines.node field of its package.json. On an older Node.js, the server fails later with unrelated-looking errors, such as require() of an ES module.

## Suggested action

Switch to a Node.js version in catalyst-core's engines.node range (for example with nvm), then run `npm install` again.
