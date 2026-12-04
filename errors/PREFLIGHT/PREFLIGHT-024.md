# PREFLIGHT-024

**Category:** PREFLIGHT

## Message

An installed package is outside its declared version range

## Details

The version in node_modules does not satisfy the range declared for it in package.json: the app's dependencies, catalyst-core's dependencies or peerDependencies, or the peerDependencies of one of catalyst-core's dependencies.

## Suggested action

Install a version in the declared range, then run `catalyst doctor` again.
