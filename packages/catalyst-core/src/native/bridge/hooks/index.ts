import WebBridge from "../WebBridge.js"

// Importing a hook starts the web half of the native bridge, so an app does
// not have to call WebBridge.init() before using one. Does nothing during a
// server render or when the bridge is already attached.
WebBridge.ensureAttached()

export { useAI } from "./useAI.js"
export { useGoogleSignIn } from "./useGoogleSignIn.js"
export { useCamera, requestCameraPermission, useCameraPermission } from "./useCamera.js"
export { useIntent } from "./useIntent.js"
export { useFilePicker } from "./useFilePicker.js"
export { useHapticFeedback, requestHapticFeedback } from "./useHapticFeedback.js"
export {
    useNotification,
    useNotificationPermission,
    requestNotificationPermission,
} from "./useNotification.js"
export { useNetworkStatus } from "./useNetworkStatus.js"
export { useDeviceInfo } from "./useDeviceInfo.js"
export { useDataProtection } from "./useDataProtection.js"
export { useSafeArea } from "./useSafeArea.js"
export { useVideoStream } from "./useVideoStream.js"
export { useNativeTransition } from "./useNativeTransition.js"
