---
title: "Server Logging in Catalyst"
sidebar_label: "Logging"
description: "Configure the Catalyst server-side logger from catalyst-core/logger in preServerInit() and use the global logger across your SSR application."
slug: logging
id: logging
---

# Logging

Catalyst provides a server-side logger through `catalyst-core/logger`. Call `configureLogger()` once in `preServerInit()` in `server/index.js`. It creates the logger and sets it as the global `logger`.

```javascript title="server/index.js"
import { configureLogger } from "catalyst-core/logger";

export const preServerInit = () => {
    configureLogger({
        enableDebugLogs: process.env.ENABLE_DEBUG_LOGS,
        enableFileLogging: process.env.ENABLE_FILE_LOGGING,
        enableConsoleLogging: process.env.ENABLE_CONSOLE_LOGGING,
    });
};
```

Keys in `config/config.json` are available on `process.env` by the time `preServerInit()` runs, so the example above reads the settings from the configuration keys below.

---

## Usage

```javascript
logger.info("User logged in");
logger.debug({ message: "Processing request", userId: 123 });
logger.error(error);
```

---

## Log Levels

| Level | Use Case |
|-------|----------|
| `info` | General information |
| `debug` | Detailed debugging |
| `error` | Errors and exceptions |

---

## Log Format

```json
{
  "loglevel": "info",
  "level": "info",
  "message": "User logged in",
  "timestamp": "2024-01-15 10:30:45"
}
```

Each logger method takes a single argument: a string, an `Error` or a plain object. Extra arguments are ignored.

---

## Configuration

Configure logging in `config/config.json`:

| Key | Default | Description |
|-----|---------|-------------|
| `ENABLE_DEBUG_LOGS` | `true` | Enable debug-level logging |
| `ENABLE_CONSOLE_LOGGING` | `true` | Also write each log as a JSON line to the console |
| `ENABLE_FILE_LOGGING` | `true` | Write logs to files |

The defaults are what `configureLogger()` uses when an option is not set, so set a key to `false` to turn it off. Catalyst does not read these keys itself; they take effect only because the example above passes them to `configureLogger()`.

`ENABLE_CONSOLE_LOGGING` does not silence the console. Every `info` and `error` call (and `debug`, when debug logs are on) always prints a coloured `INFO:`, `ERROR:` or `DEBUG:` line. With `ENABLE_CONSOLE_LOGGING` on, the same entry is printed a second time as a JSON line, so set it to `false` if you only want the coloured line.

```json title="config/config.json"
{
  "ENABLE_DEBUG_LOGS": true,
  "ENABLE_CONSOLE_LOGGING": true,
  "ENABLE_FILE_LOGGING": true
}
```

---

## File Logging

When `ENABLE_FILE_LOGGING` is `true`:

- Logs are written to `logs/info`, `logs/debug` and `logs/error` under the project root
- Log files are automatically rotated
- Logs older than 3 days are deleted
