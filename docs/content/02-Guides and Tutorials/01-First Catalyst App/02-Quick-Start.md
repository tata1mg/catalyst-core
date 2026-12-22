---
title: "Catalyst Quick Start: First React SSR App"
sidebar_label: "Quick Start"
description: "Create and run your first Catalyst app in minutes: start the dev server, add data fetching, a new route and navigation, with optional mobile builds."
slug: quick-start
id: quick-start
---

# Quick Start

Get your first Catalyst app running in under 5 minutes. This guide will have you building a universal React application with server-side rendering in no time.

---

## Prerequisites

Before you begin, make sure you have:

- **Node.js 22.12 or later** - [Download here](https://nodejs.org/)
- **npm** or **yarn** package manager
- A code editor (VS Code recommended)

---

## Step 1: Create Your App

Open your terminal and run:

```bash
npx create-catalyst-app@latest my-app
```

You'll be prompted with a few questions:

```bash
? What is your project description? My first Catalyst app
? Would you like to use TypeScript? JavaScript / TypeScript
? Would you like to use Tailwind CSS? No
? Choose state management: None
? Would you like to set up an MCP server? Yes
```

**Pro tip:** Hit Enter to accept the defaults (passing `my-app` on the command line skips the project-name prompt).

---

## Step 2: Start Development Server

Navigate to your new project and start the dev server:

```bash
cd my-app
npm run start
```

When the server is ready, it listens on port 3005 (`NODE_SERVER_PORT` in `config/config.json`).

---

## Step 3: View Your App

Open your browser and visit:

**[http://localhost:3005](http://localhost:3005)**

You'll see your Catalyst app running! 🎉

The page is **server-side rendered** - view the page source to see the HTML was generated on the server.

---

## Step 4: Make Your First Edit

Open `src/js/containers/Home/Home.js` in your editor. This is the starter page. Replace its contents with a minimal component:

```javascript
export default function Home() {
  return (
    <div className="home-page">
      <h1>Welcome to Catalyst</h1>
      <p>Edit this file and save to see hot reload in action!</p>
    </div>
  );
}
```

Change the heading to something else and **save the file** - your browser will automatically update! That's Hot Module Replacement (HMR) in action.

---

## Step 5: Add Data Fetching

Let's fetch some data on the server. A route's fetchers only run when the route component is wrapped in `split()`, which the starter's `src/js/routes/index.js` already does:

```javascript
import { split } from "catalyst-core";

const Home = split(() => import("@containers/Home/Home"));
```

Now update `Home.js`. `serverFetcher` is a static property on the default export, and the component reads the result with `useCurrentRouteData()`:

```javascript
import { useCurrentRouteData } from "catalyst-core";

function Home() {
  const { data } = useCurrentRouteData();

  return (
    <div className="home-page">
      <h1>Hello, {data?.user?.name}!</h1>
      <p>Email: {data?.user?.email}</p>
      <p>Company: {data?.user?.company?.name}</p>
    </div>
  );
}

// Runs on the server during SSR
Home.serverFetcher = async () => {
  const response = await fetch('https://jsonplaceholder.typicode.com/users/1');
  const user = await response.json();

  return { user };
};

export default Home;
```

Refresh your browser - the data was fetched on the server and rendered in the HTML!

---

## Step 6: Add a New Route

Create a new page at `src/js/containers/About/About.js`:

```javascript
export default function About() {
  return (
    <div className="about-page">
      <h1>About</h1>
      <p>This is a universal React app built with Catalyst.</p>
      <ul>
        <li>Server-side rendering</li>
        <li>Hot module replacement</li>
        <li>Automatic code splitting</li>
        <li>Ready for iOS and Android</li>
      </ul>
    </div>
  );
}
```

Register your route in `src/js/routes/index.js`:

```javascript
import { split } from "catalyst-core";

const Home = split(() => import("@containers/Home/Home"));
const About = split(() => import("@containers/About/About"));

const routes = [
  {
    path: '/',
    end: true,
    component: Home
  },
  {
    path: '/about',
    component: About
  }
];

export default routes;
```

You can also scaffold a route and its container with `npx create-catalyst-app new-route`. It registers the page with `split()`, so fetchers you add to it run.

Visit **[http://localhost:3005/about](http://localhost:3005/about)** - your new route works!

---

## Step 7: Add Navigation

Let's add links between pages. Create `src/js/containers/Navigation/Navigation.js`:

```javascript
import { Link } from 'react-router';

export default function Navigation() {
  return (
    <nav style={{ padding: '1rem', background: '#f0f0f0' }}>
      <Link to="/" style={{ marginRight: '1rem' }}>Home</Link>
      <Link to="/about">About</Link>
    </nav>
  );
}
```

Add it to your pages:

```javascript
import { useCurrentRouteData } from 'catalyst-core';
import Navigation from '@containers/Navigation/Navigation';

function Home() {
  const { data } = useCurrentRouteData();

  return (
    <>
      <Navigation />
      <div className="home-page">
        <h1>Hello, {data?.user?.name}!</h1>
        {/* ... rest of your content */}
      </div>
    </>
  );
}

// Home.serverFetcher stays as in Step 5

export default Home;
```

To load data during client-side navigation, give the route a `clientFetcher` too (see Tip 4 below).

Now you can navigate between pages with instant client-side routing!

---

## 🎉 Congratulations!

In just 5 minutes, you've:

- Created a Catalyst app
- Ran a development server
- Used server-side rendering
- Fetched data from an API
- Added routes and navigation
- Experienced hot module replacement

---

## What's Next?

### Build for Mobile (Optional - 10 minutes)

Want to see your app on iOS or Android?

```bash
# For Android
npm run android

# For iOS (macOS only)
npm run ios
```

Learn more in the [Universal Apps guide](/content/Guides%20and%20Tutorials/First%20Universal%20App/first-universal-app).

---

## Learn More

Now that you have the basics, explore these topics:

### Core Concepts
- **[Routing](/content/03-Routing/01-Defining-Routes.md)** - Nested routes, dynamic parameters, layouts
- **[Data Fetching](/content/data-fetching)** - Server and client fetchers, caching
- **[App Shell](/content/09-Core%20Concepts/01-App-Shell.md)** - Layout and app structure
- **[State Management](/content/09-Core%20Concepts/02-State-Management.md)** - Redux integration

### Building Features
- **[Styling](/content/05-Styling.md)** - CSS Modules, Sass, Tailwind
- **[Code Splitting](/content/07-Lazy%20Loading/01-Code-Splitting.md)** - Optimize bundle size
- **[Middleware](/content/Guides%20and%20Tutorials/adding-express-middlewares)** - Add authentication, logging
- **[Assets](/content/14-Best%20Practices/05-Assets.md)** - Images and static files

### Universal Apps
- **[First Universal App](/content/Guides%20and%20Tutorials/First%20Universal%20App/first-universal-app)** - Complete walkthrough
- **[Hooks](/content/API%20Reference/hooks)** - Camera, files, haptics
- **[Android Setup](/content/Guides%20and%20Tutorials/android-emulator-setup)** - Configure Android development
- **[iOS Setup](/content/Guides%20and%20Tutorials/ios-emulator-setup)** - Configure iOS development

### Tutorials
- **[Pet Adoption App](/content/Guides%20and%20Tutorials/Building%20Pet%20Adoption%20App/pet-adoption-introduction)** - Build a full-featured app step-by-step

---

## Project Structure

Your Catalyst app has this structure:

```
my-app/
├── config/
│   └── config.json        # App configuration
├── public/                # Static icons, offline/splash pages
├── src/
│   ├── js/
│   │   ├── containers/    # Page components (one folder per page)
│   │   └── routes/        # Route definitions
│   └── static/            # CSS, images, fonts
├── server/
│   ├── document.js        # HTML template
│   ├── index.js           # Server lifecycle hooks (preServerInit, etc.)
│   └── server.js          # Express middlewares (addMiddlewares)
├── client/
│   ├── index.js           # Client entry point
│   └── styles.js          # Global styles entry
├── api.js                 # Shared API helpers (@api alias)
├── buildConfig.js         # Optional Vite customization
└── package.json
```

Learn more in [Project Structure](/content/Guides%20and%20Tutorials/First%20Catalyst%20App/folder-structure).

---

## Common Commands

```bash
# Development
npm run start              # Start dev server

# Building and serving
npm run build              # Build for production
npm run serve              # Serve the production build

# Universal Apps
npm run android            # Build and run the Android app
npm run ios                # Build and run the iOS app (macOS only)
npm run android:release    # Build the signed Android release
npm run ios:release        # Build the signed iOS release (macOS only)
```

See all commands in [CLI Reference](/content/cli-reference).

---

## Need Help?

- 📖 **[Full Documentation](/)** - Comprehensive guides
- 💬 **[Discord](https://discord.gg/GTzYzP8X6s)** - Chat with the community
- 🐛 **[GitHub Issues](https://github.com/tata1mg/catalyst-core/issues)** - Report bugs
- **[Discussions](https://github.com/tata1mg/catalyst-core/discussions)** - Ask questions

---

## Tips for Success

### 1. Use TypeScript
Get better autocomplete and catch errors early by answering yes to "Would you like to use TypeScript?" when `create-catalyst-app` asks.

### 2. Leverage Server Fetchers
Attach `serverFetcher` as a static property on your page component to fetch data on the server for SSR and SEO:
```javascript
function Home() {
  const { data } = useCurrentRouteData();
  return <main>{data?.title}</main>;
}

Home.serverFetcher = async () => {
  const data = await fetchData();
  return { data };
};

export default Home;
```

### 3. Keep Components Small
Break down large components for better code splitting:
```javascript
import { lazy } from 'react';

const HeavyComponent = lazy(() => import('./HeavyComponent'));
```

### 4. Split Fetching Between Server and Client
Use `serverFetcher` for data needed in the initial HTML, and `clientFetcher` for data that can load
after hydration. This keeps the server response small without leaving the page empty:
```javascript
Home.serverFetcher = async () => ({ listing: await fetchListing() });
Home.clientFetcher = async () => ({
  // Return the same fields the page reads (Step 5 returns `{ user }`), so client-side
  // navigation to Home still has its data.
  user: await fetchUser(),
  recommendations: await fetchRecommendations(),
});
```

---

You are now ready to build production-ready universal applications.

Continue with the [Installation Guide](/content/Guides%20and%20Tutorials/First%20Catalyst%20App/installation) for more detailed setup options, or jump into [Core Concepts](/content/03-Routing/01-Defining-Routes.md) to learn how Catalyst works under the hood.
