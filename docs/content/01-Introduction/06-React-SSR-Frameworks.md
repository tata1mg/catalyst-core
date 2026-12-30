---
title: "Catalyst vs Remix, Astro & Multi-Platform"
sidebar_label: "Framework Comparison"
description: "Compare Catalyst against Remix / React Router, Astro, React Native (Expo), and Capacitor for React SSR web apps and universal mobile delivery."
slug: react-ssr-frameworks-comparison
id: react-ssr-frameworks-comparison
---

# Catalyst vs Remix, Astro & Multi-Platform

Evaluating frameworks for a new React web app — or a universal app spanning **Web, iOS, and Android**? This guide compares Catalyst directly against leading React SSR frameworks (**Next.js**, **React Router / Remix**, **Astro**) and cross-platform mobile stacks (**React Native / Expo**, **Capacitor**).

## React SSR Web Frameworks

| Dimension | Catalyst `1.x` | Next.js | React Router v7 / Remix | Astro |
| --- | --- | --- | --- | --- |
| **Core strength** | Express + Vite React SSR with optional native mobile shells | RSC, full-stack React, Vercel ecosystem | Nested loaders/actions on web standards | Content-first islands architecture (multi-UI) |
| **Bundler** | Vite 6 or Vite 8 (Rolldown + Oxc) | Turbopack / webpack | Vite | Vite |
| **Rendering modes** | Streaming SSR, PPR, Static LRU cache (per route) | SSR, RSC, SSG, ISR | SSR, SPA, prerender | SSG, SSR, islands hydration |
| **Server layer** | Express (`server/server.js`) with native lifecycle hooks | Next server / custom server | Fetch-adapter servers (Node, Cloudflare, etc.) | Adapter-based SSR |
| **Data fetching** | `serverFetcher` + `clientFetcher` + `usePPRRouteData` | RSC + Server Actions | `loader` + `clientLoader` + `action` | Frontmatter server fetch + islands |
| **Built-in security** | CSP nonces, SRI hashes, Early Hints (`103`), bot SSR | Manual / middleware | Manual / middleware | Manual / CSP experimental |
| **Native iOS & Android** | Built in (`npm run ios` / `android` + `WebBridge` hooks) | No | No | No |
| **AI agent tooling** | Built-in `catalyst-mcp` + `catalyst-ai` + WebMCP | Community MCP | Community MCP | Official docs MCP |

### How Catalyst Differs for Web Teams

- **Express stays first-class**: Existing auth, logging, APM, rate-limit, and proxy middlewares mount directly in `addMiddlewares(app)` instead of living inside constrained edge runtimes.
- **Explicit route-level control**: Every route explicitly chooses `streaming`, `ppr`, or `static`, and every lazy component explicitly chooses `ssr: true` or `ssr: false` (while still SSR-rendering for search and AI bots).
- **Predictable upgrades**: You own your `vite` and `@vitejs/plugin-react` versions in `package.json`, with `catalyst migrate check` scanning code before moving from Vite 6 to Vite 8.

## Universal & Multi-Platform Frameworks

If your roadmap covers **Web, iOS, and Android** from one repository, compare how each stack balances web SEO, native APIs, and shipping overhead:

| Dimension | Catalyst | React Native (Expo) | Capacitor |
| --- | --- | --- | --- |
| **Web SSR & SEO** | First-class React streaming SSR, PPR, `<head>` metadata, bot rendering | Web output is typically SPA/static; SSR requires separate setup | Bring your own framework (SPA by default unless paired with SSR) |
| **UI rendering on mobile** | Hosted HTTPS SSR origin in native Android/iOS WebView shells | Native platform views (`View`, `Text`, Fabric) | Bundled web assets inside WebView (typically `cap sync`) |
| **Instant web updates** | Deploy the web server — mobile users get updates immediately | Requires OTA (EAS Update) or store release | Requires re-sync/store release unless pointing at remote URL |
| **Native capabilities** | Built-in `WebBridge` hooks (camera, video stream, file picker, haptics, push, Google Sign-In, safe area, data protection, on-device AI) + internal plugin TUI | Rich native module library (Expo SDK + JSI/Turbo Modules) | Plugin ecosystem (official + community) |
| **Mobile security** | Built-in RootBeer root detection, Frida detection, emulator guard, `FLAG_SECURE`, URL allowlist | Manual / third-party libraries | Manual / third-party plugins |
| **Release tooling** | `npm run android:release` / `ios:release`, clock-based build numbers, `credentials:export` for CI | EAS Build / Xcode / Gradle | Xcode / Android Studio / Fastlane |
| **Best fit** | Content-rich, SEO-sensitive web apps & commerce/consumer apps shipping one codebase to Web + App Stores | Games, heavy gesture-driven UI, offline-first native UX | Existing SPAs wanting local-bundle store wrappers |

## Picking the Right Stack

- **Choose Catalyst** when you need **fast, SEO-first React SSR on Node/Express** today — and want the option to ship signed iOS and Android apps from the same codebase with built-in native bridges, security checks, and on-device AI (`catalyst-ai`).
- **Choose Next.js** when you want RSC-first architecture and managed Vercel hosting.
- **Choose React Router / Remix** when you want web-standards `Request`/`Response` form actions across edge runtimes.
- **Choose Astro** when shipping mostly static marketing or docs sites with minimal client JavaScript.
- **Choose React Native / Expo** when true native view rendering and 60/120 fps custom animations are the primary product requirement.

## Related Docs

- [Catalyst vs Next.js](/content/Introduction/catalyst-vs-nextjs)
- [React SSR Architecture & Benchmarks](/content/Core%20Concepts/ssr-architecture-and-benchmarks)
- [Universal App Overview](/content/Introduction/universal-app)
- [Ship a React Web App to iOS and Android](/content/Guides%20and%20Tutorials/ship-react-web-app)
