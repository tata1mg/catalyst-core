# PREFLIGHT-025

**Category:** PREFLIGHT

## Message

More than one copy of React is installed

## Details

The app, catalyst-core and react-dom must load the same physical copy of react. With two copies, hooks fail at render time with errors such as "Cannot read properties of null (reading 'useRef')".

## Suggested action

Give the app the react version catalyst-core depends on, then reinstall so npm keeps one copy. `npm ls react` lists every copy.
