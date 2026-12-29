<div align="center">
 <picture>
 <source media="(prefers-color-scheme: dark)" srcset="https://onemg.gumlet.io/staging/7ee66dfb-b5fb-4fbe-8dea-789685e45f7a.svg">
 <img alt="Catalyst logo" src="https://onemg.gumlet.io/staging/2fdb0975-8f51-4fd1-bd7d-6375d793f581.svg" height="128">
 </picture>
</div>

## Table of Contents

- Overview
- Installation

## Overview

Catalyst is a React 19 SSR framework built on Express and Vite (6 or 8). It supports streaming SSR, partial prerendering (PPR), full-page static LRU caching, route-aware data fetching (`serverFetcher` / `clientFetcher`), built-in CSP nonces and SRI hashes, Early Hints, OpenTelemetry, Sentry, and MCP tooling — with zero mobile overhead for web-only apps.

Catalyst also ships optional signed Android and iOS universal app builds with native `WebBridge` hooks from the same codebase. See the [Universal App guide](https://catalyst.1mg.com/content/Guides%20and%20Tutorials/First%20Universal%20App/first-universal-app) to get started.

## Installation

**System Requirements**

- Node.js 22.12 or later
- Compatible with **macOS**, **Linux**, and **Windows** natively (no WSL required; iOS builds require macOS and Xcode)

**Automatic Installation**

Run the following commands in the directory where you want to set up the Catalyst app:

```bash
npx create-catalyst-app@latest
```

You will see some prompts to configure your application.

```bash
cd <name-of-your-project> && npm run start
```

The development server will start at `http://localhost:3005`

## Documentation

Visit [catalyst.1mg.com](https://catalyst.1mg.com) to view the full documentation:

- [Catalyst vs Next.js](https://catalyst.1mg.com/content/Introduction/catalyst-vs-nextjs)
- [Framework Comparison](https://catalyst.1mg.com/content/Introduction/react-ssr-frameworks-comparison)
- [SSR Architecture & Benchmarks](https://catalyst.1mg.com/content/Core%20Concepts/ssr-architecture-and-benchmarks)
- [Rendering Modes (SSR, PPR & Static)](https://catalyst.1mg.com/content/Core%20Concepts/rendering-modes)
- [LLM Index (`llms.txt`)](https://catalyst.1mg.com/llms.txt)
