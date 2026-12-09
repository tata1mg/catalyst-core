---
title: "Install Catalyst: System Requirements"
sidebar_label: "Installation"
description: "Check Catalyst system requirements (Node 22.12 or later on macOS and Linux, WSL on Windows) and install it to create a new React SSR app."
slug: installation
id: installation
---
### System Requirements

* Node version [22.12](https://nodejs.org/docs/latest-v22.x/api/index.html) or later
* Supported platforms: macOS, Linux.

For windows users, we recommend using Windows Subsystem for Linux (WSL) for the best development experience.

### Automatic Installation

Execute the following commands in the directory where you wish to set up the Catalyst app:

``` shell title="terminal"
npx create-catalyst-app@latest
```

The command asks the following questions in your terminal:

* What is your project named?
* What is your project description?
* Would you like to use TypeScript? (choose JavaScript or TypeScript)
* Would you like to use Tailwind CSS?
* Choose state management (None, Redux or Redux Toolkit)
* Would you like to set up an MCP server?

To skip the questions and use the defaults (JavaScript, no Tailwind, no state management, MCP server on), run `npx create-catalyst-app@latest my-app -y`.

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

When you choose the MCP option, the setup prepares the MCP server that ships with Catalyst at `node_modules/catalyst-core/mcp_v2/mcp.js` and prints the config to add to any MCP client, such as Claude Desktop, Cursor or Deputy Dev. To add it to an existing app, run `npx create-catalyst-app catalyst-mcp` in the app folder.
