// Include the same route graph in both production bundles. The catalog tests
// build diagnostics, not client hydration.
export { default as routes } from "../src/js/routes/index.js"
