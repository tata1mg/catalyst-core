import WebBridge from "../WebBridge.js"

// Importing a hook starts the web half of the native bridge, so an app does
// not have to call WebBridge.init() before using one. Does nothing during a
// server render or when the bridge is already attached.
WebBridge.ensureAttached()

/** @docs hook:catalyst-core/hooks:useAI */
export { useAI } from "./useAI.js"
/**
 * @docs hook:catalyst-core/hooks:useVision
 * @docs hook:catalyst-core/hooks:VisionError
 */
export { useVision, VisionError } from "./useVision.js"
export type { UseVisionOptions, UseVisionResult, VisionStatus, VisionConsent, VisionModelState, Schema, ImageSource } from "./useVision.js"
/**
 * @docs hook:catalyst-core/hooks:useTranscribe
 * @docs hook:catalyst-core/hooks:TranscribeError
 */
export { useTranscribe, TranscribeError } from "./useTranscribe.js"
export type { UseTranscribeOptions, UseTranscribeResult, TranscribeStatus, TranscribeConsent, TranscribeResult, TranscribeProgress, AudioSource } from "./useTranscribe.js"
/** @docs hook:catalyst-core/hooks:useMicrophone */
export { useMicrophone } from "./useMicrophone.js"
/** @docs hook:catalyst-core/hooks:requestMicrophonePermission */
export { requestMicrophonePermission } from "./microphonePermission.js"
/** @docs hook:catalyst-core/hooks:useSpeechRecognition */
export { useSpeechRecognition } from "./useSpeechRecognition.js"
export type { UseSpeechRecognitionOptions, UseSpeechRecognitionResult, SpeechState, SpeechSupport } from "./useSpeechRecognition.js"
export type { UseMicrophoneOptions, UseMicrophoneResult } from "./useMicrophone.js"
/** @docs hook:catalyst-core/hooks:useAgent */
export { useAgent } from "./useAgent.js"
export type { AgentConsent, UseAgentOptions, UseAgentResult, UseAgentStatus, AgentTool, AgentStep, AgentLimits, AgentResult, AgentStatus, AgentConfirmRequest } from "./useAgent.js"
/**
 * @docs hook:catalyst-core/hooks:requestImage
 * @docs hook:catalyst-core/hooks:requestSpeech
 * @docs hook:catalyst-core/hooks:useImageGen
 * @docs hook:catalyst-core/hooks:useSpeech
 * @docs hook:catalyst-core/hooks:useLiveTranscribe
 * @docs hook:catalyst-core/hooks:registerDeviceImageEngine
 * @docs hook:catalyst-core/hooks:deviceImageSupport
 * @docs hook:catalyst-core/hooks:unloadDeviceImage
 * @docs hook:catalyst-core/hooks:registerDeviceSpeechEngine
 * @docs hook:catalyst-core/hooks:deviceSpeechSupport
 * @docs hook:catalyst-core/hooks:prepareDeviceSpeech
 */
export { requestImage, requestSpeech, useImageGen, useSpeech, useLiveTranscribe, registerDeviceImageEngine, deviceImageSupport, unloadDeviceImage, registerDeviceSpeechEngine, deviceSpeechSupport, prepareDeviceSpeech } from "./aiGeneration.js"
/**
 * @docs hook:catalyst-core/hooks:usePipeline
 * @docs hook:catalyst-core/hooks:runPipeline
 * @docs hook:catalyst-core/hooks:transcribeStage
 * @docs hook:catalyst-core/hooks:jsonStage
 * @docs hook:catalyst-core/hooks:imageStage
 * @docs hook:catalyst-core/hooks:speechStage
 * @docs hook:catalyst-core/hooks:codeStage
 */
export { usePipeline, runPipeline, transcribeStage, jsonStage, imageStage, speechStage, codeStage } from "./usePipeline.js"
export type { UsePipelineOptions, UsePipelineResult, UsePipelineStatus, Stage, StageContext, PipelineType, PipelineStep, PipelineResult, PipelineStatus, CloudPolicy } from "./usePipeline.js"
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
