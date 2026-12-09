---
title: "ESLint Linting Setup for Catalyst"
sidebar_label: "Linting"
description: "Set up ESLint with React and React Hooks rules in a Catalyst project, including manual setup for apps created before ESLint was bundled."
slug: linting
id: linting
---

# Linting

Projects created with `create-catalyst-app@0.0.1-beta.4` or later include ESLint configuration. For older projects, follow the manual setup below.

The starter uses ESLint 8 with a `.eslintrc` file. ESLint 9 no longer reads `.eslintrc` by default, so pin ESLint 8 if you copy this setup. New apps also get two `no-restricted-syntax` rules in `.eslintrc`: one flags a plain `<a href="/...">` for a page inside the app (use `<Link>` instead), and one flags assignments to `document.title` (use `setMetaData` instead). They also turn off `react/prop-types`.

---

## Manual Setup

### 1. Install Dependencies

```bash
npm install eslint@8 eslint-plugin-react@7 eslint-plugin-react-hooks@4 --save-dev
```

### 2. Create Configuration

```json title=".eslintrc"
{
  "env": {
    "browser": true,
    "es6": true,
    "node": true
  },
  "extends": [
    "eslint:recommended",
    "plugin:react/recommended"
  ],
  "parserOptions": {
    "sourceType": "module",
    "ecmaVersion": "latest"
  },
  "plugins": [
    "react",
    "react-hooks"
  ],
  "rules": {
    "react-hooks/exhaustive-deps": "error"
  },
  "settings": {
    "react": {
      "version": "detect"
    }
  }
}
```

### 3. Add Ignore File

```text title=".eslintignore"
build/
node_modules/
```

### 4. Add Script

```json title="package.json"
{
  "scripts": {
    "lint": "eslint ."
  }
}
```

---

## Usage

```bash
# Check for issues
npm run lint

# Fix auto-fixable issues
npm run lint -- --fix
```
