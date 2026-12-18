---
title: "clientFetcher: Client-Side Data Fetching"
sidebar_label: "Client-Side Data Fetching"
description: "Add clientFetcher to a Catalyst route so navigation fetches data on the client without a full page reload, alongside serverFetcher."
slug: client-fetcher
id: client-fetcher
sidebar_position: 5
---

# Client-Side Data Fetching

Add `clientFetcher` to enable smooth client-side navigation.

---

## Why clientFetcher?

- `serverFetcher` runs during SSR (first page load, hard refresh)
- `clientFetcher` runs during client-side navigation (clicking links)

Without `clientFetcher`, client-side navigation still happens without reloading the page, but the route receives no fetched data (`data` is `null`) until a hard refresh runs `serverFetcher`.

---

## Add clientFetcher to BreedDetails

Update `src/js/containers/BreedDetails/BreedDetails.js`:

```jsx title="src/js/containers/BreedDetails/BreedDetails.js"
import React from "react";
import { useCurrentRouteData } from "catalyst-core";
import { useParams, Link } from "react-router";

const BreedDetails = () => {
  const { breed } = useParams();
  const { data, error, isFetching } = useCurrentRouteData();

  if (isFetching) return <div>Loading...</div>;
  if (error) return <div>Error: {error.message}</div>;

  const images = data?.message || [];

  return (
    <div style={{ padding: "20px" }}>
      <Link to="/" style={{ color: "#4CAF50" }}>
        ← Back to Breeds
      </Link>
      <h1 style={{ textTransform: "capitalize" }}>{breed} Dogs</h1>
      <div style={{ display: "flex", gap: "20px", flexWrap: "wrap" }}>
        {images.slice(0, 8).map((url, index) => (
          <img
            key={index}
            src={url}
            alt={`${breed} ${index + 1}`}
            style={{ width: "250px", height: "250px", objectFit: "cover", borderRadius: "8px" }}
          />
        ))}
      </div>
    </div>
  );
};

// Server-side fetcher
BreedDetails.serverFetcher = async ({ params }) => {
  const response = await fetch(`https://dog.ceo/api/breed/${params.breed}/images`);
  return response.json();
};

// Client-side fetcher
BreedDetails.clientFetcher = async ({ params }) => {
  const response = await fetch(`https://dog.ceo/api/breed/${params.breed}/images`);
  return response.json();
};

export default BreedDetails;
```

---

## Add clientFetcher to Home

Update `src/js/containers/Home/Home.js` to add `clientFetcher`:

```jsx
// Add after serverFetcher
Home.clientFetcher = async () => {
  const response = await fetch("https://dog.ceo/api/breeds/list/all");
  return response.json();
};
```

---

## Test Navigation

Click on breed cards and use the back link. Navigation is now smooth without full page reloads.

---

## When to Use Each Fetcher

| Scenario | Fetcher Used |
|----------|--------------|
| Direct URL visit | `serverFetcher` |
| Page refresh | `serverFetcher` |
| Click `<Link>` | `clientFetcher` |
| `useNavigate()` | `clientFetcher` |

Fetched data is cached in the browser per URL (path plus query string). `clientFetcher` runs the first time navigation reaches a URL whose data is not loaded yet, including a link that changes only the query string. Going back to a page you already visited, or to the page the server rendered, reuses its data instead of fetching again. Call `refetch()` from `useCurrentRouteData()` when you need fresh data.

Next, we'll add styling to make the app look better.
