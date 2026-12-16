import WebBridge from "../WebBridge.js"

// Importing a hook starts the web half of the native bridge, so an app does
// not have to call WebBridge.init() before using one. Does nothing during a
// server render or when the bridge is already attached.
WebBridge.ensureAttached()

/** @docs hook:catalyst-core/hooks:useAI */
export { useAI } from "./useAI.js"
/** @docs hook:catalyst-core/hooks:useGoogleSignIn */
export { useGoogleSignIn } from "./useGoogleSignIn.js"
/**
 * @docs hook:catalyst-core/hooks:useCamera
 * @docs hook:catalyst-core/hooks:requestCameraPermission
 * @docs hook:catalyst-core/hooks:useCameraPermission
 */
export { useCamera, requestCameraPermission, useCameraPermission } from "./useCamera.js"
/** @docs hook:catalyst-core/hooks:useIntent */
export { useIntent } from "./useIntent.js"
/** @docs hook:catalyst-core/hooks:useFilePicker */
export { useFilePicker } from "./useFilePicker.js"
/**
 * @docs hook:catalyst-core/hooks:useHapticFeedback
 * @docs hook:catalyst-core/hooks:requestHapticFeedback
 */
export { useHapticFeedback, requestHapticFeedback } from "./useHapticFeedback.js"
/**
 * @docs hook:catalyst-core/hooks:useNotification
 * @docs hook:catalyst-core/hooks:useNotificationPermission
 * @docs hook:catalyst-core/hooks:requestNotificationPermission
 */
export {
    useNotification,
    useNotificationPermission,
    requestNotificationPermission,
} from "./useNotification.js"
/** @docs hook:catalyst-core/hooks:useNetworkStatus */
export { useNetworkStatus } from "./useNetworkStatus.js"
/** @docs hook:catalyst-core/hooks:useDeviceInfo */
export { useDeviceInfo } from "./useDeviceInfo.js"
/** @docs hook:catalyst-core/hooks:useDataProtection */
export { useDataProtection } from "./useDataProtection.js"
/** @docs hook:catalyst-core/hooks:useSafeArea */
export { useSafeArea } from "./useSafeArea.js"
/** @docs hook:catalyst-core/hooks:useVideoStream */
export { useVideoStream } from "./useVideoStream.js"
/** @docs hook:catalyst-core/hooks:useNativeTransition */
export { useNativeTransition } from "./useNativeTransition.js"
