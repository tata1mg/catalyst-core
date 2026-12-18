---
title: "Install Catalyst and Create a Project"
sidebar_label: "Installation"
description: "Scaffold the Catalyst pet adoption tutorial app with create-catalyst-app, verify Node >= 22.12, inspect key files, and launch localhost:3005."
slug: installation
id: installation
sidebar_position: 1
---

# Installation

Let's scaffold the Pet Adoption app and verify your local Catalyst environment before building routes and fetchers.

## System Requirements

- **Node.js `22.12` or later** (required by `catalyst-core` `package.json` `engines.node`).
- macOS or Linux (Windows users should use WSL2).

## Create the Starter Project

```bash
npx create-catalyst-app@latest
```

When prompted:

- Set the application name to `pet-adoption-app`.
- Select the **Redux** JavaScript template.

## Start the Development Server

```bash
cd pet-adoption-app
npm run start
```

Wait for the `Ready in ...` banner, then open **http://localhost:3005** in your browser to see the Catalyst starter page.

## Generated Project Layout

```text
pet-adoption-app/
├── api.js                    # @api request helper (wraps fetch + API_URL)
├── buildConfig.js            # Optional Vite clientPlugins / ssrPlugins hook
├── config/
│   └── config.json           # Server, CLIENT_ENV_VARIABLES, and native settings
├── src/
│   ├── js/
│   │   ├── containers/       # App shell and route components
│   │   ├── routes/           # Route definitions and RouterDataProvider wiring
│   │   └── store/            # Redux store configuration
│   └── static/               # Global CSS and fonts
├── client/
│   └── index.js              # Browser hydration entry (hydrationReady)
├── server/
│   ├── document.js           # HTML shell (<Head /> and <Body />)
│   ├── index.js              # Server lifecycle hooks (preServerInit, etc.)
│   └── server.js             # Express middlewares (addMiddlewares)
├── public/                   # Favicon, offline.html, icons, splash assets
└── package.json              # Scripts and required _moduleAliases
```

Next, we'll create our first route and mock data listing.
