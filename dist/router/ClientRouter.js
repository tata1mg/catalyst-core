import { createBrowserRouter } from "react-router";
import { preparedRoutes } from "@catalyst/template/src/js/routes/utils";
import { registerCatalystServiceWorker } from "../offline/registerServiceWorker.js";
import { warnIfPPRHydrationBoundaryMissing } from "../web-router/components/PPR.jsx";
registerCatalystServiceWorker();

/**
 * Options for {@link clientRouter}. Every property is passed on to the app's `preparedRoutes`.
 */

/**
 * @returns returns browsers routers (client routes)
 */
const clientRouter = options => {
  const browserRouter = createBrowserRouter(preparedRoutes(options));
  warnIfPPRHydrationBoundaryMissing();
  return browserRouter;
};

/** @docs export:catalyst-core/router/ClientRouter:default */
export default clientRouter;
