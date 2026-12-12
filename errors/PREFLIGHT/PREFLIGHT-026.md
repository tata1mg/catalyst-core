# PREFLIGHT-026

**Category:** PREFLIGHT

## Message

A declared package is not installed

## Details

package.json declares the package, but it cannot be found in node_modules from the package that imports it.

## Suggested action

Run `npm install`, then run `catalyst doctor` again.
