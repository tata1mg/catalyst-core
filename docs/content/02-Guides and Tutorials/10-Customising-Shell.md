---
title: "Customize the HTML Document Shell"
sidebar_label: "Customising Shell"
description: "Customize the server-rendered HTML shell in server/document.js to add head metadata, scripts and styles, and read request data in Catalyst."
slug: customising-shell
id: customising-shell
---

# Customising Shell

The document is the HTML template served by the Node server for every page request. Customizing it allows you to modify the `<head>`, `<body>`, and other HTML elements.

Create or edit `server/document.js` to customize:

## Basic Structure

```jsx title="server/document.js"
import React from "react";
import { Head, Body } from "catalyst-core";

function Document(props) {
  return (
    <html lang="en">
      <Head {...props} />
      <Body {...props} />
    </html>
  );
}

export default Document;
```

## Adding Global Metadata

```jsx title="server/document.js"
import React from "react";
import { Head, Body } from "catalyst-core";

function Document(props) {
  return (
    <html lang="en">
      <Head {...props}>
        <meta name="description" content="My Catalyst App" />
        <meta name="theme-color" content="#007bff" />
        <link rel="icon" href="/favicon.ico" />
      </Head>
      <Body {...props} />
    </html>
  );
}

export default Document;
```

## Adding Scripts and Styles

```jsx title="server/document.js"
import React from "react";
import { Head, Body } from "catalyst-core";

function Document(props) {
  return (
    <html lang="en">
      <Head {...props}>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <script src="https://analytics.example.com/script.js" async />
      </Head>
      <Body {...props}>
        {/* Content injected after the app */}
        <script
          dangerouslySetInnerHTML={{
            __html: `console.log('App loaded');`,
          }}
        />
      </Body>
    </html>
  );
}

export default Document;
```

With [`CSP_NONCE_ENABLE`](/content/11-API%20Reference/02-Configuration.mdx) on, pass `props.nonce` to custom scripts and style tags in `Head` or `Body`. Catalyst applies the nonce to its own scripts and, starting in the release after 1.7.0, its own inline style tags. Use CSS classes for styles applied to elements:

```jsx title="server/document.js"
import React from "react";
import { Head, Body } from "catalyst-core";

function Document(props) {
  return (
    <html lang="en">
      <Head {...props}>
        <script src="https://analytics.example.com/script.js" async nonce={props.nonce} />
        <style nonce={props.nonce}>{`body { margin: 0; }`}</style>
      </Head>
      <Body {...props}>
        <script
          nonce={props.nonce}
          dangerouslySetInnerHTML={{ __html: `console.log('App loaded');` }}
        />
      </Body>
    </html>
  );
}

export default Document;
```

See [Security](/content/Best%20Practices/security) for how the nonce is generated and how to set a matching `Content-Security-Policy` header.

## Accessing Request Data

The `props` object includes the request, allowing server-side customization:

```jsx title="server/document.js"
import React from "react";
import { Head, Body } from "catalyst-core";

function Document(props) {
  const { req } = props;
  const lang = req.headers["accept-language"]?.split(",")[0] || "en";

  return (
    <html lang={lang}>
      <Head {...props} />
      <Body {...props} />
    </html>
  );
}

export default Document;
```

## Props Reference

| Prop | Description |
|------|-------------|
| `req` | Express request object |
| `res` | Express response object |
| `jsScripts` | The page's module script tags, rendered by `Head` |
| `inlineCss` | Critical CSS, inlined by `Head` |
| `metaTags` | Route metadata from `setMetaData`, rendered by `Head` |
| `jsx` | The rendered React tree, rendered by `Body` |
| `fetcherData` | Data from the route's `serverFetcher` |
| `initialState` | Serialized Redux state (if using Redux) |
| `nonce` | Per-request CSP nonce, set when `CSP_NONCE_ENABLE` is on (undefined otherwise) |
