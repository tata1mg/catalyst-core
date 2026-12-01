// catalyst-core finds this package and resolves `vite` and
// `@vitejs/plugin-react` from its folder when a command runs with --vite8.
// See catalyst-core/src/vite/toolchain.js.
module.exports = { packageDir: __dirname }
