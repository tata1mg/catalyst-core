// The catalog tests diagnostics, not HMR. Vite can open an HMR socket in
// middleware mode while the offline manifest loads routes; keep it disabled.
export default { devServer: { ws: false } }
