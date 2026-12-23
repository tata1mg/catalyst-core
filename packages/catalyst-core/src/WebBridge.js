// Vite 8 and Node hand "type": "module" importers the whole CommonJS exports object; unwrap it.
import bridgeModule from "./native/bridge/WebBridge.js"

export default bridgeModule.default ?? bridgeModule
