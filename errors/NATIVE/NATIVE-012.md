# NATIVE-012

**Category:** NATIVE

## Message

This app cannot be bundled

## Details

A bundled app (WEBVIEW_CONFIG.bundled) carries its web files inside it and runs without a server. It works on Android only for now. --bundled is for an app that has the setting on. No server is there to run a serverFetcher, so a page that has one without a clientFetcher would open without its data.

## Suggested action

Set WEBVIEW_CONFIG.bundled to true in config/config.json, build it for Android, and give every page that has a serverFetcher a clientFetcher too.
