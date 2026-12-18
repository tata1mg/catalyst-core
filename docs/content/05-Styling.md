---
title: "Styling: CSS, CSS Modules and SCSS"
sidebar_label: "Styling"
slug: styling
id: styling
description: "Style Catalyst apps with global CSS, scoped CSS Modules and SCSS, organise stylesheet folders, and integrate third-party CSS libraries."
---

# Styling

Catalyst supports multiple styling approaches out of the box.

---

## Folder Structure

Keep shared and component-level styles in predictable locations:

```text
src/
├── static/
│   └── css/
│       └── base/
│           ├── layout.css
│           └── theme.css
└── js/
    └── containers/
        ├── Card/
        │   ├── Card.js
        │   └── Card.scss
        └── Home/
            ├── Home.js
            └── Home.module.css
```

- Use `src/static/css/base` for global styles shared across the app.
- Keep component or page-specific styles next to the component that uses them.
- Use `.module.css` for scoped CSS. Every `.scss` file outside `src/static/css` is treated as a CSS Module automatically, so `Card.scss` and `Card.module.scss` behave the same.

---

## Global CSS

Place global styles in `/src/static/css/base` and import them in `client/styles.js` through the `@css` alias (it points to `src/static/css`):

```css title="src/static/css/base/layout.css"
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

.container {
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 16px;
}
```

```javascript title="client/styles.js"
import "@css/base/layout.css";
```

> Files under `src/static/css` are not processed as CSS Modules. Put global SCSS there too (the scaffold imports `@css/base/index.scss`); any `.scss` file elsewhere is scoped as a CSS Module.

---

## CSS Modules

CSS Modules scope styles locally by generating unique class names. Use the `.module.css` extension:

```css title="src/js/containers/Home/Home.module.css"
.wrapper {
  padding: 20px;
}

.title {
  color: #333;
  font-size: 24px;
}

.button {
  background: #007bff;
  color: white;
  border: none;
  padding: 10px 20px;
}
```

```jsx title="src/js/containers/Home/Home.js"
import styles from "./Home.module.css";

function Home() {
  return (
    <div className={styles.wrapper}>
      <h1 className={styles.title}>Welcome</h1>
      <button className={styles.button}>Click me</button>
    </div>
  );
}
```

---

## SCSS

Catalyst includes Sass support. An `.scss` file outside `src/static/css` is a CSS Module, so import it as an object (`import css from "./Card.scss"`) and use `css.card`. For global SCSS, place the file in `src/static/css`.

```scss title="src/js/containers/Card/Card.scss"
$primary-color: #007bff;
$border-radius: 8px;

.card {
  border-radius: $border-radius;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);

  &:hover {
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.15);
  }

  .header {
    background: $primary-color;
    color: white;
    padding: 16px;
  }

  .body {
    padding: 16px;
  }
}
```

---

## Third-Party Libraries

Libraries like Material UI can be integrated without additional build configuration.

### Tailwind CSS

`create-catalyst-app` has a Tailwind option that sets this up for you. To add it to an existing app, install `tailwindcss` and `@tailwindcss/postcss`, and create a `postcss.config.cjs` in the project root:

```javascript title="postcss.config.cjs"
module.exports = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};
```

Then add `@import "tailwindcss";` to your global stylesheet, `src/static/css/base/index.scss` (this is what the scaffold does).
