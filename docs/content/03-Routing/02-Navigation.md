---
title: "Navigation and Links in Catalyst"
sidebar_label: "Navigation"
slug: navigation
id: navigation
sidebar_position: 2
description: "Navigate in Catalyst apps with React Router's Link component and useNavigate hook, pass state, replace history, and redirect from fetchers."
---

# Navigation

The examples use the integrated router in Catalyst `1.x`. For legacy `0.2.x`, keep the equivalent imports
from `@tata1mg/router` until upgrading.

Catalyst builds on [React Router v7](https://reactrouter.com) for navigation. React Router is a peer dependency, so install it alongside Catalyst and import router components and hooks from `react-router` directly:

```bash
npm install react-router@^7.18.2
```

You can navigate using the `Link` component, `useNavigate` hook, or within fetcher functions.

---

## Link Component

Use `Link` for declarative navigation:

```jsx
import { Link } from "react-router";

function Navigation() {
  return (
    <nav>
      <Link to="/">Home</Link>
      <Link to="/about">About</Link>
      <Link to="/user/123">User Profile</Link>
    </nav>
  );
}
```

---

## useNavigate Hook

Use `useNavigate` for programmatic navigation:

```jsx
import { useNavigate } from "react-router";

function LoginButton() {
  const navigate = useNavigate();

  const handleLogin = async () => {
    await performLogin();
    navigate("/dashboard");
  };

  return <button onClick={handleLogin}>Login</button>;
}
```

### With State

```jsx
navigate("/product/detail", {
  state: { fromPage: "product-list" }
});
```

### Replace History

```jsx
navigate("/login", { replace: true });
```

---

## Navigation in Fetchers

`clientFetcher` receives a `navigate` function. `serverFetcher` has no `navigate`; it receives the Express `res` object and redirects with `res.redirect()`:

### Client Fetcher

```javascript
Home.clientFetcher = async ({ navigate }) => {
  const isAuthenticated = await checkAuth();

  if (!isAuthenticated) {
    navigate("/login");
    return;
  }

  return fetchData();
};
```

### Server Fetcher

On the server, use `res.redirect()` to send an HTTP redirect:

```javascript
Home.serverFetcher = async ({ res }) => {
  const isAuthenticated = await checkServerAuth();

  if (!isAuthenticated) {
    res.redirect("/login");
    return;
  }

  return fetchServerData();
};
```
