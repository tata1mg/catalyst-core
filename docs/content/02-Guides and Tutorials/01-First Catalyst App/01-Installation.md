---
title: "Install Catalyst: System Requirements"
sidebar_label: "Installation"
description: "Check Catalyst system requirements (Node 22.12 or later on macOS, Linux or Windows) and install it to create a new React SSR app."
slug: installation
id: installation
---
### System Requirements

* Node version [22.12](https://nodejs.org/docs/latest-v22.x/api/index.html) or later
* Supported platforms: macOS, Linux, Windows.
* Optional: [Bun](https://bun.sh) 1.5 or later can run `catalyst start`, `build` and `serve`. See [Running on Bun](/content/cli-reference#running-on-bun).

On Windows, Catalyst runs natively in PowerShell, Command Prompt or Git Bash, so WSL is not needed. Every command works there except the iOS ones, which need macOS and Xcode.

### Automatic Installation

Execute the following commands in the directory where you wish to set up the Catalyst app:

``` shell title="terminal"
npx create-catalyst-app@latest
```

Upon successful installation, you will see the following prompts in your terminal:

* What is your project named?
* What is your project description?
* Would you like to use TypeScript?
* Would you like to use Tailwind CSS?
* Choose state management (None, Redux or Redux Toolkit)
* Would you like to set up an MCP server?

Once the packages are installed, move into the new project folder and start the development server with the following command:

``` shell title="terminal"
cd project-name
npm run start
```

* Navigate to [http://localhost:3005](http://localhost:3005/)

The development server should now be up and running.

### Native Framework Support

Catalyst comes with built-in support for:
* **TypeScript** - Full type safety and modern JavaScript features
* **Tailwind CSS** - Utility-first CSS framework for rapid UI development  
* **Local MCP Server** - Built-in Model Context Protocol server for enhanced development workflow

All these options can be configured when creating an app using `create-catalyst-app` and choosing these options during the setup process.

When you choose the MCP option, Catalyst configures `node_modules/catalyst-core/mcp_v2/mcp.js` inside your project and prints the entry to add to MCP clients like Claude Desktop, Cursor, or Deputy Dev (see [MCP Integration](/content/mcp-integration)). Every new app also gets an `AGENTS.md`, which tells AI coding agents to use the Catalyst MCP server, and a `CLAUDE.md` that points Claude Code to it.
