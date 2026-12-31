# Catalyst

<div align="center">
 <picture>
 <source media="(prefers-color-scheme: dark)" srcset="https://onemg.gumlet.io/staging/7ee66dfb-b5fb-4fbe-8dea-789685e45f7a.svg">
 <img alt="Catalyst logo" src="https://onemg.gumlet.io/staging/2fdb0975-8f51-4fd1-bd7d-6375d793f581.svg" height="128">
 </picture>
</div>

Catalyst is an open-source React 19 SSR framework built on Express and Vite (6 or 8) with **Streaming SSR**, **Partial Prerendering (PPR)**, and **Static LRU caching** — with zero mobile overhead for web-only apps, plus optional signed Android and iOS universal app builds from the same codebase.

## Quick Start

`create-catalyst-app` requires Node.js 22.12 or later. Node.js 20 support has been dropped.

Create a new Catalyst app with:

```sh
npx create-catalyst-app@latest
```

Then start the generated app:

```sh
cd <your-app>
npm run start
```

The development server starts at `http://localhost:3005`.

## Documentation

Read the full documentation at [catalyst.1mg.com](https://catalyst.1mg.com).

Useful starting points:

- [Getting Started](https://catalyst.1mg.com/content/Introduction/getting-started)
- [First Catalyst App](https://catalyst.1mg.com/content/Guides%20and%20Tutorials/First%20Catalyst%20App/quick-start)
- [Universal App Setup](https://catalyst.1mg.com/content/Guides%20and%20Tutorials/First%20Universal%20App/first-universal-app)
- [Catalyst vs Next.js](https://catalyst.1mg.com/content/Introduction/catalyst-vs-nextjs)
- [Framework Comparison](https://catalyst.1mg.com/content/Introduction/react-ssr-frameworks-comparison)
- [SSR Architecture & Benchmarks](https://catalyst.1mg.com/content/Core%20Concepts/ssr-architecture-and-benchmarks)
- [Catalyst AI](https://catalyst.1mg.com/content/Catalyst%20AI/what-is-catalyst-ai)
- [LLM Index (`llms.txt`)](https://catalyst.1mg.com/llms.txt)

## Packages

- [`catalyst-core`](./packages/catalyst-core): the React 19 SSR and universal app framework package.
- [`create-catalyst-app`](./packages/create-catalyst-app): the CLI for scaffolding new Catalyst apps.
- [`catalyst-ai`](./packages/catalyst-ai): optional multi-provider AI package (cloud, browser WebGPU/Prompt API, and on-device mobile).

## Requirements

- Node.js 22.12 or later.
- macOS, Linux, or Windows natively (no WSL required). iOS builds require macOS and Xcode.

## Repository

This repository is a monorepo containing the framework package, scaffolding CLI, docs app, and internal test fixture.

- `packages/catalyst-core`: framework package
- `packages/create-catalyst-app`: CLI and scaffold templates
- `examples/catalyst-core-test`: standalone fixture app used to test `catalyst-core`
- `docs`: Catalyst documentation app

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for issue and pull-request templates and the review checklist.

Install dependencies and create local docs config before running build/test commands:

```sh
npm run setup
```

Common development commands:

```sh
npm run core:build
npm run core:test
npm run cca:test
npm run docs:build
```

To scaffold a real app from the current branch packages:

```sh
npm run sandbox:create -- --name release-test
```

The sandbox app is created under `.sandbox/<name>` and uses a local packed `catalyst-core` from the current branch.
