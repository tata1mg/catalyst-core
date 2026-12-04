# PREFLIGHT-029

**Category:** PREFLIGHT

## Message

PUBLIC_STATIC_ASSET_URL points at this machine, but other machines can reach the server

## Details

Catalyst builds the page's script, style, image and font URLs from PUBLIC_STATIC_ASSET_URL. A browser on another machine reads localhost or 127.0.0.1 as itself, so if this config is deployed, its pages arrive without those assets (issues #299, #336).

## Suggested action

Set PUBLIC_STATIC_ASSET_URL to "" so pages load assets from the host that served them, or to the public origin or CDN that serves them. Then run the build again: the build inlines the value.
