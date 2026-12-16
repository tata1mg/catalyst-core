---
title: "Universal App Cache Management"
description: "Configure web resource caching for Catalyst Android and iOS WebView apps, including cache patterns, revalidation and cache lifecycle."
---

# Universal App Cache Management

## Overview
The cache manager implementation provides efficient caching mechanisms for web resources in both Android and iOS WebView applications. It supports configurable caching patterns, revalidation strategies, and automatic cache cleanup.

## Configuration

### Android Configuration
Configure caching through the `config.json` file:

```json
{
  "WEBVIEW_CONFIG": {
    "android": {
      "cachePattern": "*.css,*.js"
    }
  }
}
```

Configuration options:
- `cachePattern`: Comma-separated list of file patterns to cache (e.g., "*.css,*.js")

The command decides the build type, not the config: `npm run android` makes a debug build for development with Hot Module Replacement (HMR), and `npm run android:release` makes the release build. `buildType` in `WEBVIEW_CONFIG.android` is deprecated.

### iOS Configuration
Configure caching through `WEBVIEW_CONFIG.ios.cachePattern`:

```json
{
  "WEBVIEW_CONFIG": {
    "ios": {
      "cachePattern": ["*.css", "*.js"]
    }
  }
}
```

Configuration options:
- `cachePattern`: An array of file patterns to cache (e.g., `["*.css", "*.js"]`). A single string is read as one pattern, not split on commas.

`npm run ios` makes a debug build for development, and `npm run ios:release` makes the release build. `buildType` in `WEBVIEW_CONFIG.ios` is deprecated.

## Cache Pattern Format

Both platforms support wildcard patterns for cache matching:
- `*.css`: Matches all CSS files
- `*.js`: Matches all JavaScript files
- Multiple patterns go in one comma-separated string on Android, and in an array on iOS
- File extensions are case-insensitive

## Internal Implementation

### Android Cache Manager

The Android implementation features:

1. Two-Level Caching:
   - Memory cache using LruCache for fast access
   - Disk cache for persistence
   
2. Cache Entry Management:
   - Cache entries include:
     - Response data
     - Timestamp
     - ETag
     - Last-Modified headers

3. Cache Validation Strategy:
   - Implements stale-while-revalidate pattern
   - Handles cache expiration
   - Supports background revalidation

4. Automatic Cache Maintenance:
   - Maximum cache size: 100MB
   - Automatic cleanup of expired entries
   - LRU (Least Recently Used) eviction policy

### iOS Cache Manager

The iOS implementation uses a custom `URLProtocol` and `URLCache`:

1. Request Interception:
   - Intercepts WebView requests matching cache patterns or offline route subresources
   - Handles both HTTP and HTTPS schemes

2. Caching Strategy:
   - Checks in-memory `resourceCache` before network requests
   - Serves fresh entries (up to 60 s), triggers background revalidation for stale entries (60–360 s), and refetches expired entries (> 360 s) without sending `ETag` or `Last-Modified` conditional request headers
   - Configured `URLCache` capacities: 10 MB memory, 50 MB disk

3. Resource Handling:
   - MIME type preservation
   - Error handling

## Cache Lifecycle

Android and iOS use different default freshness and revalidation windows:

### Content States (Android)

1. Fresh Content (`<= 24 hours`)
   - Content is served directly from memory or disk cache
   - No network request is made

2. Stale Content (`24–25 hours`)
   - Cached response is served immediately
   - Background revalidation runs with `If-None-Match` (`ETag`) / `If-Modified-Since` (`Last-Modified`) when present

3. Expired Content (`> 25 hours`)
   - Cache entry is discarded
   - Fresh content is fetched synchronously from the network

### Content States (iOS)

1. Fresh Content (`<= 60 seconds`)
   - Served immediately from `resourceCache` with no network request

2. Stale Content (`60–360 seconds`, i.e., 60 s fresh + 300 s stale window)
   - Served immediately while a background fetch refreshes the entry

3. Expired Content (`> 360 seconds`)
   - Fresh content is fetched from the network and stored in `resourceCache`

This stale-while-revalidate pattern provides:
- Optimal user experience with immediate responses
- Efficient network usage
- Up-to-date content without sacrificing performance
- Graceful handling of network issues

## Best Practices

1. Cache Pattern Selection:
   - Cache static assets (CSS, JS, images)
   - Avoid caching dynamic content
   - Use specific patterns to prevent over-caching

2. Development Workflow:
   - Develop with debug builds (`npm run android`, `npm run ios`)
   - Test cache patterns thoroughly in release builds (`npm run android:release`, `npm run ios:release`)

3. Memory Management:
   - Monitor cache size in low-memory conditions
   - Implement cache cleanup when app goes to background

### Production vs Development

Keep one `cachePattern` for both and pick the build with the command:

```bash
# Development: debug build against the dev server, with HMR
npm run android
npm run ios

# Production: signed release build
npm run android:release
npm run ios:release
```

In apps created before Catalyst 1.2.0, run `npm run buildApp:android` and `npm run buildApp:ios`, and add `-- --release` for the release build, for example `npm run buildApp:android -- --release`. Setting `buildType` to `release` still builds a release, with a deprecation warning.
