const REPO_BLOB_BASE = "https://github.com/tata1mg/catalyst-core/blob/main/errors"

export const ERROR_CODES = {
    PREFLIGHT_CONFIG_MISSING: "PREFLIGHT-001",
    PREFLIGHT_CONFIG_NOT_OBJECT: "PREFLIGHT-002",
    PREFLIGHT_CONFIG_KEY_MISSING: "PREFLIGHT-003",
    PREFLIGHT_PACKAGE_JSON_MISSING: "PREFLIGHT-004",
    PREFLIGHT_PACKAGE_JSON_INVALID: "PREFLIGHT-005",
    PREFLIGHT_MODULE_ALIAS_MISSING: "PREFLIGHT-006",
    PREFLIGHT_MODULE_ALIAS_NOT_OBJECT: "PREFLIGHT-007",
    PREFLIGHT_MODULE_ALIAS_RESTRICTED: "PREFLIGHT-008",
    PREFLIGHT_MODULE_ALIAS_KEY_MISSING: "PREFLIGHT-009",
    PREFLIGHT_PRE_SERVER_INIT_MISSING: "PREFLIGHT-010",
    PREFLIGHT_PRE_SERVER_INIT_NOT_FUNCTION: "PREFLIGHT-011",
    PREFLIGHT_MIDDLEWARE_MISSING: "PREFLIGHT-012",
    PREFLIGHT_MIDDLEWARE_NOT_FUNCTION: "PREFLIGHT-013",
    PREFLIGHT_REDUCER_MISSING: "PREFLIGHT-014",
    PREFLIGHT_REDUCER_NOT_FUNCTION: "PREFLIGHT-015",
    PREFLIGHT_CONFIGURE_STORE_MISSING: "PREFLIGHT-016",
    PREFLIGHT_CONFIGURE_STORE_NOT_FUNCTION: "PREFLIGHT-017",
    PREFLIGHT_GET_ROUTES_MISSING: "PREFLIGHT-018",
    PREFLIGHT_GET_ROUTES_NOT_FUNCTION: "PREFLIGHT-019",
    PREFLIGHT_CUSTOM_DOCUMENT_MISSING: "PREFLIGHT-020",
    PREFLIGHT_CUSTOM_DOCUMENT_NOT_FUNCTION: "PREFLIGHT-021",
    PREFLIGHT_BUILD_STALE: "PREFLIGHT-022",
    PREFLIGHT_WEBMCP_PROVIDER_MISSING: "PREFLIGHT-023",
    PREFLIGHT_WEBMCP_SHIM_MISSING: "PREFLIGHT-024",
    // 025–030 are reserved by the other preflight changes in flight.
    PREFLIGHT_VITE_UNDECLARED: "PREFLIGHT-031",
    PREFLIGHT_VITE_MISSING: "PREFLIGHT-032",
    PREFLIGHT_VITE_UNSUPPORTED: "PREFLIGHT-033",
    PREFLIGHT_VITE_PLUGIN_MISSING: "PREFLIGHT-034",
    PREFLIGHT_VITE_PLUGIN_MISMATCH: "PREFLIGHT-035",
    PREFLIGHT_VITE_MISMATCH: "PREFLIGHT-036",

    PROCESS_SERVER_INIT_FAILED: "PROCESS-001",
    PROCESS_USER_HOOK_FAILED: "PROCESS-002",
    PROCESS_OFFLINE_MANIFEST_FAILED: "PROCESS-003",

    BUNDLE_UPSTREAM_ERROR: "BUNDLE-000",
    BUNDLE_MISSING_EXPORT: "BUNDLE-001",
    BUNDLE_UNRESOLVED_IMPORT: "BUNDLE-002",
    BUNDLE_SYNTAX_ERROR: "BUNDLE-003",
    BUNDLE_PLUGIN_ERROR: "BUNDLE-004",
    IOS_UPSTREAM_ERROR: "IOS-000",
    IOS_SIMULATOR_APP_NOT_FOUND: "IOS-001",
    IOS_XCODE_NOT_INSTALLED: "IOS-002",
    IOS_XCODE_SETUP_PENDING: "IOS-003",
    IOS_SIMULATOR_RUNTIME_MISSING: "IOS-004",
    IOS_APP_ICON_INVALID: "IOS-005",
    IOS_APP_ICON_HAS_ALPHA: "IOS-006",
    IOS_REQUIRES_MACOS: "IOS-007",
    IOS_SIGNING_NOT_SET_UP: "IOS-010",
    IOS_ASC_API_KEY_INVALID: "IOS-011",
    IOS_MANUAL_SIGNING_INVALID: "IOS-012",
    IOS_EXPORT_METHOD_INVALID: "IOS-013",
    IOS_DEVICE_NOT_FOUND: "IOS-014",
    IOS_DEVICE_HOST_UNREACHABLE: "IOS-015",
    IOS_DEVICE_FAMILY_INVALID: "IOS-016",
    IOS_APP_ICON_MISSING_IPAD: "IOS-017",
    MAC_UPSTREAM_ERROR: "MAC-000",
    MAC_CONFIG_INVALID: "MAC-001",
    MAC_REQUIRES_MACOS: "MAC-002",
    ANDROID_UPSTREAM_ERROR: "ANDROID-000",
    ANDROID_EMULATOR_BOOT_TIMEOUT: "ANDROID-001",
    ANDROID_UPLOAD_KEY_MISSING: "ANDROID-005",
    ANDROID_UPLOAD_KEY_INVALID: "ANDROID-006",
    ANDROID_JDK_NOT_FOUND: "ANDROID-007",
    ANDROID_SDK_SETUP_DECLINED: "ANDROID-008",
    ANDROID_CMDLINE_TOOLS_INSTALL_FAILED: "ANDROID-009",
    ANDROID_APP_ICON_INVALID: "ANDROID-010",
    ANDROID_NO_DEVICE: "ANDROID-011",

    NATIVE_RELEASE_PRIVATE_HOST: "NATIVE-001",
    NATIVE_INVALID_BUILD_NUMBER: "NATIVE-002",
    NATIVE_PLACEHOLDER_APP_ID: "NATIVE-003",
    NATIVE_INVALID_URL: "NATIVE-004",
    NATIVE_ANSWER_NEEDS_TERMINAL: "NATIVE-005",
    NATIVE_DEV_SERVER_NOT_ANSWERING: "NATIVE-006",
    NATIVE_CREDENTIALS_SECRET_INVALID: "NATIVE-007",
    NATIVE_CREDENTIALS_MISSING: "NATIVE-008",
    NATIVE_CREDENTIALS_TOO_LARGE: "NATIVE-009",
    NATIVE_INVALID_APP_ID: "NATIVE-010",
    NATIVE_RELEASE_OUTPUT_EXISTS: "NATIVE-011",

    RUNTIME_NATIVE_PERMISSION_DENIED: "RUNTIME-NATIVE-001",
    RUNTIME_NATIVE_PERMISSION_REQUIRED: "RUNTIME-NATIVE-002",
    RUNTIME_NATIVE_NETWORK_UNAVAILABLE: "RUNTIME-NATIVE-003",
    RUNTIME_NATIVE_DOWNLOAD_FAILED: "RUNTIME-NATIVE-004",
    RUNTIME_NATIVE_FILE_NOT_FOUND: "RUNTIME-NATIVE-005",
    RUNTIME_NATIVE_FILE_TOO_LARGE: "RUNTIME-NATIVE-006",
    RUNTIME_NATIVE_STORAGE_FULL: "RUNTIME-NATIVE-007",
    RUNTIME_NATIVE_FILE_CORRUPTED: "RUNTIME-NATIVE-008",
    RUNTIME_NATIVE_OPERATION_CANCELLED: "RUNTIME-NATIVE-009",
    RUNTIME_NATIVE_NO_FILE_SELECTED: "RUNTIME-NATIVE-010",
    RUNTIME_NATIVE_INVALID_FILE_TYPE: "RUNTIME-NATIVE-011",
    RUNTIME_NATIVE_INVALID_PARAMETERS: "RUNTIME-NATIVE-012",
    RUNTIME_NATIVE_BRIDGE_UNAVAILABLE: "RUNTIME-NATIVE-013",
    RUNTIME_NATIVE_FEATURE_UNSUPPORTED: "RUNTIME-NATIVE-014",
    RUNTIME_NATIVE_INTERNAL_ERROR: "RUNTIME-NATIVE-015",
    RUNTIME_NATIVE_CAMERA_UNAVAILABLE: "RUNTIME-NATIVE-016",
    RUNTIME_NATIVE_CAMERA_IN_USE: "RUNTIME-NATIVE-017",

    RUNTIME_NATIVE_BRIDGE_INVALID_CALLBACK: "RUNTIME-NATIVE-018",
    RUNTIME_NATIVE_BRIDGE_HANDLER_NOT_REGISTERED: "RUNTIME-NATIVE-019",
    RUNTIME_NATIVE_BRIDGE_HANDLER_THREW: "RUNTIME-NATIVE-020",
    RUNTIME_NATIVE_BRIDGE_INVALID_REGISTRATION: "RUNTIME-NATIVE-021",
    RUNTIME_NATIVE_BRIDGE_INIT_FAILED: "RUNTIME-NATIVE-022",

    RUNTIME_WEB_RENDER_FAILED: "RUNTIME-WEB-001",
    RUNTIME_WEB_FETCHER_FAILED: "RUNTIME-WEB-002",
    RUNTIME_WEB_SERVER_SIDE_FUNCTION_FAILED: "RUNTIME-WEB-003",
    RUNTIME_WEB_REQUEST_HANDLING_FAILED: "RUNTIME-WEB-004",

    AI_UPSTREAM_ERROR: "AI-000",
    AI_DISABLED: "AI-001",
    AI_PROVIDER_NOT_CONFIGURED: "AI-002",
    AI_INVALID_REQUEST_BODY: "AI-003",
    AI_NATIVE_BRIDGE_UNAVAILABLE: "AI-004",
    AI_NATIVE_STREAM_NOT_READY: "AI-005",
    AI_NATIVE_REQUEST_FAILED: "AI-006",
    AI_NATIVE_CALLBACK_ERROR: "AI-007",
    AI_WEB_WORKER_UNAVAILABLE: "AI-008",
    AI_WEB_WORKER_CRASHED: "AI-009",
    AI_PACKAGE_NOT_INSTALLED: "AI-010",
}

// One entry per catalyst-owned code. Foreign/wrapped errors (see wrapForeignError)
// intentionally do not get an entry here beyond their per-stage wrapper code —
// we don't author docs or specific meanings for errors we don't originate.
export const ERROR_DEFINITIONS = {
    [ERROR_CODES.PREFLIGHT_CONFIG_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "config not found in config folder",
        defaultDetails: "A config object must be exported from the config folder in your project root.",
        suggestedAction:
            "Create config/config.json (or config/index.js) exporting the required config object.",
    },
    [ERROR_CODES.PREFLIGHT_CONFIG_NOT_OBJECT]: {
        category: "PREFLIGHT",
        defaultMessage: "config export is not an object",
        defaultDetails: "The config folder must export a plain object.",
        suggestedAction: "Ensure config/config.json exports an object, not a string, array, or function.",
    },
    [ERROR_CODES.PREFLIGHT_CONFIG_KEY_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "required key missing inside config.json",
        defaultDetails: "config.json is missing one or more required keys.",
        suggestedAction:
            "Add the missing key to config.json. See the config.json reference in the framework docs.",
    },
    [ERROR_CODES.PREFLIGHT_PACKAGE_JSON_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "package.json not found in the project",
        defaultDetails: "A package.json must exist in the project root directory.",
        suggestedAction: "Run this command from the project root, or restore package.json.",
    },
    [ERROR_CODES.PREFLIGHT_PACKAGE_JSON_INVALID]: {
        category: "PREFLIGHT",
        defaultMessage: "package.json should be defined in project root directory",
        defaultDetails: "package.json exists but could not be parsed as an object.",
        suggestedAction: "Check package.json for valid JSON syntax.",
    },
    [ERROR_CODES.PREFLIGHT_MODULE_ALIAS_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "moduleAliases not found in package.json",
        defaultDetails: "package.json must export a moduleAliases object.",
        suggestedAction: "Add a moduleAliases object to package.json.",
    },
    [ERROR_CODES.PREFLIGHT_MODULE_ALIAS_NOT_OBJECT]: {
        category: "PREFLIGHT",
        defaultMessage: "moduleAliases named object should be exported from package.json",
        defaultDetails: "moduleAliases was found in package.json but is not an object.",
        suggestedAction: "Ensure moduleAliases is exported as an object in package.json.",
    },
    [ERROR_CODES.PREFLIGHT_MODULE_ALIAS_RESTRICTED]: {
        category: "PREFLIGHT",
        defaultMessage: "catalyst keyword is restricted for defining aliases",
        defaultDetails: "Module alias keys containing 'catalyst' are reserved by the framework.",
        suggestedAction: "Rename the alias to something that does not contain 'catalyst'.",
    },
    [ERROR_CODES.PREFLIGHT_MODULE_ALIAS_KEY_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "required module alias not defined inside package.json",
        defaultDetails: "One or more required module aliases are missing from moduleAliases.",
        suggestedAction: "Add the missing alias to the moduleAliases object in package.json.",
    },
    [ERROR_CODES.PREFLIGHT_PRE_SERVER_INIT_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "preServerInit named function should be defined in server/index.js",
        defaultDetails: "server/index.js must export a preServerInit function.",
        suggestedAction:
            "Export a preServerInit function from server/index.js, or remove the reference to it.",
    },
    [ERROR_CODES.PREFLIGHT_PRE_SERVER_INIT_NOT_FUNCTION]: {
        category: "PREFLIGHT",
        defaultMessage: "preServerInit should be a function present in server/index.js",
        defaultDetails: "preServerInit was found but is not a function.",
        suggestedAction: "Ensure preServerInit is exported as a function.",
    },
    [ERROR_CODES.PREFLIGHT_MIDDLEWARE_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "addMiddlewares named function not found in server/server.js",
        defaultDetails: "server/server.js must export an addMiddlewares function.",
        suggestedAction: "Export an addMiddlewares function from server/server.js.",
    },
    [ERROR_CODES.PREFLIGHT_MIDDLEWARE_NOT_FUNCTION]: {
        category: "PREFLIGHT",
        defaultMessage: "addMiddlewares should be a function present in server/server.js",
        defaultDetails: "addMiddlewares was found but is not a function.",
        suggestedAction: "Ensure addMiddlewares is exported as a function.",
    },
    [ERROR_CODES.PREFLIGHT_REDUCER_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "reducer not found in src/js/containers/App/reducer",
        defaultDetails: "A reducer must be exported from src/js/containers/App/reducer.",
        suggestedAction: "Export a reducer from src/js/containers/App/reducer.",
    },
    [ERROR_CODES.PREFLIGHT_REDUCER_NOT_FUNCTION]: {
        category: "PREFLIGHT",
        defaultMessage: "reducer should be present in src/js/containers/App/reducer",
        defaultDetails: "The reducer export was found but is not a function.",
        suggestedAction: "Ensure the reducer is exported as a function.",
    },
    [ERROR_CODES.PREFLIGHT_CONFIGURE_STORE_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "configureStore not found in file src/js/store/index.js",
        defaultDetails: "src/js/store/index.js must export a configureStore function.",
        suggestedAction: "Export a configureStore function from src/js/store/index.js.",
    },
    [ERROR_CODES.PREFLIGHT_CONFIGURE_STORE_NOT_FUNCTION]: {
        category: "PREFLIGHT",
        defaultMessage: "configureStore should be a function exported from src/js/store/index.js",
        defaultDetails: "configureStore was found but is not a function.",
        suggestedAction: "Ensure configureStore is exported as a function.",
    },
    [ERROR_CODES.PREFLIGHT_GET_ROUTES_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "getRoutes not found in file src/js/routes/utils.js",
        defaultDetails: "src/js/routes/utils.js must export a getRoutes function.",
        suggestedAction: "Export a getRoutes function from src/js/routes/utils.js.",
    },
    [ERROR_CODES.PREFLIGHT_GET_ROUTES_NOT_FUNCTION]: {
        category: "PREFLIGHT",
        defaultMessage: "getRoutes should be a function exported from src/js/routers/index.js",
        defaultDetails: "getRoutes was found but is not a function.",
        suggestedAction: "Ensure getRoutes is exported as a function.",
    },
    [ERROR_CODES.PREFLIGHT_CUSTOM_DOCUMENT_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "document not found in file server/document.js",
        defaultDetails: "server/document.js must export a document component.",
        suggestedAction: "Export a document React component from server/document.js.",
    },
    [ERROR_CODES.PREFLIGHT_CUSTOM_DOCUMENT_NOT_FUNCTION]: {
        category: "PREFLIGHT",
        defaultMessage: "document should be a react component exported from server/document.js",
        defaultDetails: "document was found but is not a function/component.",
        suggestedAction: "Ensure document is exported as a React component (function).",
    },
    [ERROR_CODES.PREFLIGHT_BUILD_STALE]: {
        category: "PREFLIGHT",
        defaultMessage: "The build is stale: config/config.json changed since it was built",
        defaultDetails:
            "PUBLIC_STATIC_ASSET_URL, PUBLIC_STATIC_ASSET_PATH and the CLIENT_ENV_VARIABLES values are inlined into the bundles at build time, so serving this build would use the old values.",
        suggestedAction: "Run `npm run build` again, then `npm run serve`.",
    },
    [ERROR_CODES.PREFLIGHT_WEBMCP_PROVIDER_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "useTool is used, but WebMcpProvider is not mounted",
        defaultDetails:
            "The app registers WebMCP tools with useTool from catalyst-core/webmcp, and no source file mounts WebMcpProvider. Without the provider the tools are not tied to a route and are not offered to agents. This is a warning: the build continues.",
        suggestedAction:
            'In the app shell (src/js/containers/App/index.js), import { WebMcpProvider } from "catalyst-core/webmcp" and wrap <Outlet /> in <WebMcpProvider routes={routes}>. For browsers without built-in WebMCP, also call installShim() from "catalyst-core/webmcp/shim" in the same file, behind `typeof document !== "undefined"`.',
    },

    [ERROR_CODES.PREFLIGHT_WEBMCP_SHIM_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "WebMCP tools are set up, but the WebMCP shim is not installed",
        defaultDetails:
            "The app registers tools with useTool and mounts WebMcpProvider, and no source file under src/ or client/ imports installShim from catalyst-core/webmcp/shim. A browser without built-in WebMCP has no document.modelContext, so the tools are not offered to agents there. This is a warning: the build continues.",
        suggestedAction:
            'In the app shell (src/js/containers/App/index.js), import { installShim } from "catalyst-core/webmcp/shim" and call it before the provider mounts: `if (typeof document !== "undefined") installShim()`.',
    },

    [ERROR_CODES.PREFLIGHT_VITE_UNDECLARED]: {
        category: "PREFLIGHT",
        defaultMessage: "This app does not declare Vite in package.json.",
        defaultDetails: "catalyst-core runs on the Vite your app installs, so the app has to choose one.",
        suggestedAction:
            "Declare a supported pair of Vite and @vitejs/plugin-react in the app's package.json.",
    },
    [ERROR_CODES.PREFLIGHT_VITE_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "Vite is not installed.",
        defaultDetails: "catalyst-core could not resolve the Vite that the app declared in package.json.",
        suggestedAction: "Run npm install --include=dev to install the app's declared build tools.",
    },
    [ERROR_CODES.PREFLIGHT_VITE_UNSUPPORTED]: {
        category: "PREFLIGHT",
        defaultMessage: "The installed Vite version is not supported by catalyst-core.",
        defaultDetails:
            "catalyst-core supports the Vite ranges listed as peer dependencies in its package.json.",
        suggestedAction:
            "Install one of the supported Vite and @vitejs/plugin-react pairs listed in the error.",
    },
    [ERROR_CODES.PREFLIGHT_VITE_PLUGIN_MISSING]: {
        category: "PREFLIGHT",
        defaultMessage: "@vitejs/plugin-react is not installed.",
        defaultDetails: "The React plugin must be installed alongside the Vite that catalyst-core uses.",
        suggestedAction:
            "Install the version of @vitejs/plugin-react listed for your Vite version in the error.",
    },
    [ERROR_CODES.PREFLIGHT_VITE_PLUGIN_MISMATCH]: {
        category: "PREFLIGHT",
        defaultMessage: "The installed @vitejs/plugin-react version does not go with the installed Vite.",
        defaultDetails: "Each supported Vite major needs a matching version of @vitejs/plugin-react.",
        suggestedAction: "Install the @vitejs/plugin-react version recommended for your Vite in the error.",
    },
    [ERROR_CODES.PREFLIGHT_VITE_MISMATCH]: {
        category: "PREFLIGHT",
        defaultMessage: "The app and catalyst-core resolve different Vite versions.",
        defaultDetails: "Vite plugins may load the app's own Vite while catalyst-core loads another version.",
        suggestedAction:
            "Run one Vite: install vite where catalyst-core is installed, and in a workspace give every app the Vite at the workspace root.",
    },

    [ERROR_CODES.PROCESS_SERVER_INIT_FAILED]: {
        category: "PROCESS",
        defaultMessage: "preServerInit threw an error during server startup",
        defaultDetails:
            "The preServerInit hook failed. Note: server startup currently continues despite this error (tracked separately as a fix — see issue #298); this code only identifies which hook failed.",
        suggestedAction: "Fix the error thrown inside your preServerInit hook (see the cause above).",
    },
    [ERROR_CODES.PROCESS_USER_HOOK_FAILED]: {
        category: "PROCESS",
        defaultMessage: "A user-defined hook threw an error",
        defaultDetails:
            "A user-defined hook (e.g. onRouteMatch, onFetcherError, onServerError) threw. It was caught so the SSR pipeline keeps running; see the cause above for which hook and why.",
        suggestedAction: "Fix the error thrown inside the hook (see the cause above).",
    },

    [ERROR_CODES.PROCESS_OFFLINE_MANIFEST_FAILED]: {
        category: "PROCESS",
        defaultMessage: "Generating the offline manifest failed",
        defaultDetails:
            "The production bundles built, but the step that loads app routes and writes the offline manifest failed.",
        suggestedAction:
            "Fix the error shown above and rebuild. If the app does not need offline snapshots, set OFFLINE_SNAPSHOTS_ENABLE to false in config/config.json.",
    },

    [ERROR_CODES.BUNDLE_UPSTREAM_ERROR]: {
        category: "BUNDLE",
        defaultMessage: "Build failed in an upstream bundler step",
        defaultDetails:
            "The bundler reported a failure that did not match a more specific Catalyst error code.",
        suggestedAction: "Read the upstream error message/code printed above and fix the underlying issue.",
    },
    [ERROR_CODES.BUNDLE_MISSING_EXPORT]: {
        category: "BUNDLE",
        defaultMessage: "Build failed: an import names something its module does not export",
        defaultDetails:
            "Usually happens with a Vite-based (Rollup) dependency whose published build no longer exports that name, for example after a version change or rename.",
        suggestedAction:
            "Check the module's exports and update the import name, or install a dependency version that exports it.",
    },
    [ERROR_CODES.BUNDLE_UNRESOLVED_IMPORT]: {
        category: "BUNDLE",
        defaultMessage: "Build failed: an import could not be resolved",
        defaultDetails:
            "Wrong path, an alias missing from `package.json` `_moduleAliases`, or a dependency (including a Vite-based one) that is not installed.",
        suggestedAction:
            "Check the import path and package.json _moduleAliases, or install the missing dependency.",
    },
    [ERROR_CODES.BUNDLE_SYNTAX_ERROR]: {
        category: "BUNDLE",
        defaultMessage: "Build failed: a source file could not be parsed or transformed",
        defaultDetails:
            "The bundler or a source transform rejected the file before it could be included in the build.",
        suggestedAction: "Fix the syntax or unsupported construct named in the error, then rebuild.",
    },
    [ERROR_CODES.BUNDLE_PLUGIN_ERROR]: {
        category: "BUNDLE",
        defaultMessage: "Build failed: a Vite plugin reported an error",
        defaultDetails: "A Vite or app plugin failed while processing a module or running a build hook.",
        suggestedAction:
            "Fix the plugin's reported error in the affected file, or check that plugin's configuration and version.",
    },
    [ERROR_CODES.IOS_UPSTREAM_ERROR]: {
        category: "IOS",
        defaultMessage: "iOS build failed in an upstream toolchain step",
        defaultDetails:
            "This wraps an error from Xcode/CocoaPods. See the printed upstream output for the cause.",
        suggestedAction:
            "Read the upstream Xcode/CocoaPods error printed above and fix the underlying issue.",
    },
    [ERROR_CODES.IOS_SIMULATOR_APP_NOT_FOUND]: {
        category: "IOS",
        defaultMessage: "Could not find an installed iOS Simulator app",
        defaultDetails:
            "Neither DeviceHub.app (Xcode 27+, bundle id com.apple.dt.Devices) nor the legacy Simulator.app (bundle id com.apple.iphonesimulator) is installed under Xcode's Contents/Applications. The simulator itself may still boot headlessly via simctl, but catalyst-core cannot open or focus its window.",
        suggestedAction:
            "Confirm a full Xcode.app (not just Command Line Tools) is installed and selected via xcode-select -p, then reopen it once from Spotlight so macOS registers its app bundle.",
    },
    // The messages and suggested actions of IOS-002..006 and IOS-010..015 are
    // copied into src/native/utils.js NATIVE_ERRORS;
    // test/native/nativeConfig.test.ts keeps the two equal.
    [ERROR_CODES.IOS_XCODE_NOT_INSTALLED]: {
        category: "IOS",
        defaultMessage: "Full Xcode is not installed or selected",
        defaultDetails:
            "setupEmulator:ios and buildApp:ios need Xcode.app, not only the Command Line Tools. xcode-select -p does not point inside an Xcode app bundle, so there is no simulator, iOS SDK or app-building xcodebuild.",
        suggestedAction:
            "Install Xcode from the Mac App Store, then run sudo xcode-select -s /Applications/Xcode.app/Contents/Developer.",
    },
    [ERROR_CODES.IOS_XCODE_SETUP_PENDING]: {
        category: "IOS",
        defaultMessage: "Xcode setup is not finished",
        defaultDetails:
            "The Xcode licence has not been accepted or its first-launch components are not installed, so xcodebuild and simctl refuse to run. Both steps need an administrator password: in a terminal they run after a yes, and without one --accept-licenses (the licence) and --yes (first launch) run them with sudo -n, which works only where sudo needs no password.",
        suggestedAction:
            "Run sudo xcodebuild -license accept and sudo xcodebuild -runFirstLaunch, then retry.",
    },
    [ERROR_CODES.IOS_SIMULATOR_RUNTIME_MISSING]: {
        category: "IOS",
        defaultMessage: "No iOS simulator runtime installed",
        defaultDetails:
            "Xcode has no available iOS simulator runtime, so there is no simulator to create or boot. The runtime is a download of several gigabytes and is only fetched after a yes in an interactive terminal or with --yes.",
        suggestedAction:
            "Run catalyst setupEmulator:ios in a terminal or with --yes, or run xcodebuild -downloadPlatform iOS yourself.",
    },
    [ERROR_CODES.IOS_APP_ICON_INVALID]: {
        category: "IOS",
        defaultMessage: "App icon is not usable",
        defaultDetails:
            "public/icon.png becomes the app's single 1024x1024 universal AppIcon, so it must be a PNG file, square, and at least 1024 by 1024 pixels.",
        suggestedAction:
            "Replace public/icon.png with a square PNG of at least 1024x1024 pixels, or add the sized icons in public/ios/appIcons.",
    },
    [ERROR_CODES.IOS_APP_ICON_HAS_ALPHA]: {
        category: "IOS",
        defaultMessage: "App icon has transparency",
        defaultDetails:
            "App Store Connect rejects app icons with an alpha channel (ITMS-90717). public/icon.png has an alpha channel or a transparency chunk, which fails an iOS release build. Debug builds only warn.",
        suggestedAction:
            "Export public/icon.png without an alpha channel (flatten it onto a solid background), then rebuild.",
    },
    [ERROR_CODES.IOS_REQUIRES_MACOS]: {
        category: "IOS",
        defaultMessage: "iOS builds need macOS and Xcode",
        defaultDetails:
            "buildApp:ios and setupEmulator:ios drive Xcode and the iOS Simulator, which only run on macOS. Everything else, including the Android commands, works on this machine.",
        suggestedAction:
            "Build the iOS app on a Mac or a macOS CI runner. Plain catalyst buildApp and catalyst setupEmulator skip iOS on other systems and carry on with Android.",
    },
    [ERROR_CODES.IOS_SIGNING_NOT_SET_UP]: {
        category: "IOS",
        defaultMessage: "iOS code signing is not set up",
        defaultDetails:
            "A device or release build needs a signing identity and provisioning profile. A release signs with the first of: a .p12 and its profile in credentials/ios/, an installed ios.provisioningProfile, an App Store Connect API key in credentials/ios/, an App Store profile installed on this Mac for the app id (with its certificate in the keychain), or the Apple account signed in to Xcode for WEBVIEW_CONFIG.ios.developmentTeam. xcodebuild reported a signing failure, or a release build has no team to sign for. A debug build for an iPhone signs with WEBVIEW_CONFIG.ios.developmentTeam from config/config.json, and with the installed development profile ios.provisioningProfile names when that is set. When an App Store release finds no App Store profile for its bundle id and has nothing else to sign with, the error says so first.",
        suggestedAction:
            "For an App Store release, install the App Store provisioning profile for your bundle id (download it from developer.apple.com, or with Xcode > Settings > Accounts > Download Manual Profiles) or set WEBVIEW_CONFIG.ios.provisioningProfile to an installed profile's name. Otherwise, sign in to Xcode (Xcode > Settings > Accounts) with the Apple account that has your company's team. For a debug build on an iPhone, set WEBVIEW_CONFIG.ios.developmentTeam in config/config.json to your 10-character team ID (with Xcode signed in to that team, Xcode signs automatically), or also set ios.provisioningProfile to the name of an installed development profile that includes this iPhone. When ios.provisioningProfile is set, check that the profile includes this iPhone, matches the bundle id, and that its certificate is in your keychain. In CI, put the signing files in credentials/ios/ and set CATALYST_IOS_CREDENTIALS to the output of catalyst credentials:export ios.",
    },
    [ERROR_CODES.IOS_ASC_API_KEY_INVALID]: {
        category: "IOS",
        defaultMessage: "App Store Connect API key settings are incomplete or wrong",
        defaultDetails:
            "Cloud signing uses an App Store Connect API key from credentials/ios/ (in CI, unpacked from CATALYST_IOS_CREDENTIALS), which takes three values: the AuthKey_*.p8 file, its key ID and the issuer ID. Some of them are there but not all, there is more than one .p8 file, or the key ID is not letters and digits.",
        suggestedAction:
            "Put the AuthKey_*.p8 file in credentials/ios/, and an ascIssuerId line (plus ascKeyId when the file is renamed) in credentials/ios/signing.properties. In CI, run catalyst credentials:export ios again and paste the value into CATALYST_IOS_CREDENTIALS.",
    },
    [ERROR_CODES.IOS_MANUAL_SIGNING_INVALID]: {
        category: "IOS",
        defaultMessage: "Manual signing inputs are incomplete or wrong",
        defaultDetails:
            "Local signing imports the .p12 from credentials/ios/ into a temporary keychain and installs its provisioning profile for the build. Only one of the .p12 and the .mobileprovision is there, there are several of either, the p12Password in signing.properties is wrong, the p12 has no code signing identity, or the profile is unreadable, expired or for another bundle ID.",
        suggestedAction:
            "Keep one distribution .p12 and the .mobileprovision for WEBVIEW_CONFIG.appId in credentials/ios/, with a p12Password line in credentials/ios/signing.properties, and check that they belong together. In CI, run catalyst credentials:export ios again and paste the value into CATALYST_IOS_CREDENTIALS.",
    },
    [ERROR_CODES.IOS_EXPORT_METHOD_INVALID]: {
        category: "IOS",
        defaultMessage: "Unknown iOS export method",
        defaultDetails:
            "WEBVIEW_CONFIG.ios.exportMethod picks how the release archive is exported to an IPA. Xcode 26 accepts app-store-connect, release-testing, enterprise and debugging; the older names app-store, ad-hoc and development are mapped to them with a warning.",
        suggestedAction:
            "Set WEBVIEW_CONFIG.ios.exportMethod to app-store-connect (the default), release-testing, enterprise or debugging.",
    },
    [ERROR_CODES.IOS_DEVICE_NOT_FOUND]: {
        category: "IOS",
        defaultMessage: "No connected iPhone found",
        defaultDetails:
            "buildApp:ios --device builds for a connected iPhone, and xcrun devicectl lists none that is paired and reachable. An iPhone shows up once it is unlocked, trusts this Mac and has Developer Mode on.",
        suggestedAction:
            "Connect the iPhone with a cable, unlock it, accept Trust This Computer and turn on Developer Mode (Settings > Privacy & Security), then retry; or leave out --device to use the simulator.",
    },
    [ERROR_CODES.IOS_DEVICE_HOST_UNREACHABLE]: {
        category: "IOS",
        defaultMessage: "No address the iPhone can reach this Mac on",
        defaultDetails:
            "A debug build on a physical iPhone loads the dev server from this Mac over the local network, at the Mac's Bonjour name (its Local Hostname plus .local) or its LAN IP address. This Mac has neither a Local Hostname nor a private IPv4 address on an active interface.",
        suggestedAction:
            "Join the Mac and the iPhone to the same Wi-Fi network and check the Local Hostname in System Settings > General > Sharing, then retry.",
    },
    [ERROR_CODES.IOS_DEVICE_FAMILY_INVALID]: {
        category: "IOS",
        defaultMessage: "Unknown iOS device family",
        defaultDetails:
            "WEBVIEW_CONFIG.ios.deviceFamily picks the devices the app runs on. It takes one of three strings: iphone, ipad or universal (both). Without the key the app is universal.",
        suggestedAction: 'Set WEBVIEW_CONFIG.ios.deviceFamily to "iphone", "ipad" or "universal".',
    },
    [ERROR_CODES.IOS_APP_ICON_MISSING_IPAD]: {
        category: "IOS",
        defaultMessage: "App icons do not cover iPad",
        defaultDetails:
            "The app targets iPad (WEBVIEW_CONFIG.ios.deviceFamily is ipad or universal, and universal is what a config without the key gets), but its icons are the sized files in public/ios/appIcons, which cover iPhone sizes only. App Store Connect rejects an iPad-capable upload that has no iPad icons, so a release exported for App Store Connect stops here, before Xcode archives it. The release checks signing first, so when signing is not set up IOS-010 is reported before this. A release with another ios.exportMethod only warns, and debug builds are not checked.",
        suggestedAction:
            "For an iPhone-only app, set WEBVIEW_CONFIG.ios.deviceFamily to iphone. To keep iPad, replace the sized icons in public/ios/appIcons with a single 1024x1024 public/icon.png, which covers every device.",
    },
    // The messages and suggested actions of MAC-001 and MAC-002 are copied
    // into src/native/utils.js NATIVE_ERRORS.
    [ERROR_CODES.MAC_UPSTREAM_ERROR]: {
        category: "MAC",
        defaultMessage: "Mac app build failed in an upstream toolchain step",
        defaultDetails:
            "This wraps an error from the Swift compiler or codesign while building the Mac app. See the printed upstream output for the cause.",
        suggestedAction:
            "Read the upstream error printed above. If it is about signing, check WEBVIEW_CONFIG.mac.signingIdentity against security find-identity -v -p codesigning. To compile from scratch, delete .catalyst/mac in the app and build again.",
    },
    [ERROR_CODES.MAC_CONFIG_INVALID]: {
        category: "MAC",
        defaultMessage: "Mac app setting is not usable",
        defaultDetails:
            "WEBVIEW_CONFIG.mac holds the settings of the Mac app. A key in it is unknown, has the wrong type or contradicts another one, so catalyst buildApp:mac stops before it compiles anything.",
        suggestedAction:
            'Set the key named in the message under WEBVIEW_CONFIG.mac in config/config.json: window (width, height, minWidth, minHeight in points), titleBar ("standard" or "overlay"), settingsPath (a path such as /settings), signingIdentity (a certificate name), urlSchemes (a list such as acme-shop), provisioningProfile (the path of a .provisionprofile file for signingIdentity) or push (firebase or apns).',
    },
    [ERROR_CODES.MAC_REQUIRES_MACOS]: {
        category: "MAC",
        defaultMessage: "Mac app builds need macOS and the Swift tools",
        defaultDetails:
            "catalyst buildApp:mac compiles with the Swift tools of Xcode or of the Command Line Tools. It stops when it does not run on macOS, or when xcrun swift does not start: nothing is installed, or the Xcode licence is not accepted.",
        suggestedAction:
            "On a Mac, run xcode-select --install, or sudo xcodebuild -license accept when Xcode is installed. Elsewhere, build on a Mac or a macOS CI runner.",
    },
    [ERROR_CODES.ANDROID_UPSTREAM_ERROR]: {
        category: "ANDROID",
        defaultMessage: "Android build failed in an upstream toolchain step",
        defaultDetails: "This wraps an error from Gradle. See the printed upstream output for the cause.",
        suggestedAction: "Read the upstream Gradle error printed above and fix the underlying issue.",
    },
    [ERROR_CODES.ANDROID_EMULATOR_BOOT_TIMEOUT]: {
        category: "ANDROID",
        defaultMessage: "Timed out waiting for the Android emulator to boot",
        defaultDetails:
            "buildApp:android launched the configured AVD but it did not appear in `adb devices` or did not finish booting (sys.boot_completed=1 and init.svc.bootanim=stopped) within the timeout.",
        suggestedAction:
            "Try booting the AVD manually first (emulator -avd <name>) to see the actual startup error, check available disk space/RAM, or increase the emulator's cold-boot allowance if the device is unusually slow.",
    },
    // The messages and suggested actions of ANDROID-005..011 are copied into
    // src/native/utils.js NATIVE_ERRORS (the CJS native subtree can't import
    // this module); test/native/nativeConfig.test.ts keeps the two equal.
    [ERROR_CODES.ANDROID_UPLOAD_KEY_MISSING]: {
        category: "ANDROID",
        defaultMessage: "No upload key for the release build",
        defaultDetails:
            "A release build signs the app bundle with the app's upload key. None was found in credentials/android/ or in the CATALYST_ANDROID_CREDENTIALS secret. A new key is only created after a yes in an interactive terminal, and never for an app that is already on Google Play.",
        suggestedAction:
            "Run catalyst buildApp:android --release once in a terminal to create credentials/android/upload.jks, then back it up with catalyst credentials:export android. In CI, set the CATALYST_ANDROID_CREDENTIALS secret to the output of catalyst credentials:export android.",
    },
    [ERROR_CODES.ANDROID_UPLOAD_KEY_INVALID]: {
        category: "ANDROID",
        defaultMessage: "Upload key settings are incomplete or wrong",
        defaultDetails:
            "An upload key was found but cannot be used: the keystore or its keystore.properties is missing, no store password was given, or keytool rejected the password or alias.",
        suggestedAction:
            "Check credentials/android/keystore.properties against credentials/android/upload.jks. In CI, run catalyst credentials:export android again and update the CATALYST_ANDROID_CREDENTIALS secret.",
    },
    [ERROR_CODES.ANDROID_JDK_NOT_FOUND]: {
        category: "ANDROID",
        defaultMessage: "No JDK 17 to 23 found",
        defaultDetails:
            "Gradle 8.13 and the Android SDK tools need JDK 17 to 23. None was found in JAVA_HOME, /usr/libexec/java_home, Android Studio's bundled runtime, the java on PATH or (on Windows) the usual JDK install folders (a JDK 24 or newer is skipped), and none could be installed: this is not macOS, Homebrew is missing, or the install was declined.",
        suggestedAction:
            "Install JDK 17 or 21 (macOS: brew install --cask zulu@17; Linux: your distribution's openjdk-17-jdk package; Windows: Android Studio, or winget install Microsoft.OpenJDK.17) and set JAVA_HOME, or on macOS run catalyst buildApp:android in a terminal, or with --yes, to install it.",
    },
    [ERROR_CODES.ANDROID_SDK_SETUP_DECLINED]: {
        category: "ANDROID",
        defaultMessage: "Android SDK setup was declined",
        defaultDetails:
            "buildApp:android or setupEmulator:android found Android SDK pieces to download (command-line tools, packages or a system image), an emulator to create, or SDK licences to accept, and the answer was no. Without them the app cannot be built or run.",
        suggestedAction:
            "Run the command again and answer yes, or pass --yes to allow the downloads and --accept-licenses to accept the Android SDK licences.",
    },
    [ERROR_CODES.ANDROID_CMDLINE_TOOLS_INSTALL_FAILED]: {
        category: "ANDROID",
        defaultMessage: "Could not install the Android command-line tools",
        defaultDetails:
            "The pinned Android command-line tools archive could not be downloaded, did not match its published SHA-256, or could not be unpacked into <sdk>/cmdline-tools/latest.",
        suggestedAction:
            "Check your network or proxy and retry, or download the command-line tools from https://developer.android.com/studio#command-tools and unzip them so that <sdk>/cmdline-tools/latest/bin/sdkmanager exists.",
    },
    [ERROR_CODES.ANDROID_APP_ICON_INVALID]: {
        category: "ANDROID",
        defaultMessage: "App icon is not usable",
        defaultDetails:
            "public/icon.png becomes the Android launcher icon when public/android/appIcons has no per-density icons, so it must be a PNG file, square, and at least 1024 by 1024 pixels.",
        suggestedAction:
            "Replace public/icon.png with a square PNG of at least 1024x1024 pixels, or add per-density icons in public/android/appIcons.",
    },
    [ERROR_CODES.ANDROID_NO_DEVICE]: {
        category: "ANDROID",
        defaultMessage: "No Android phone connected",
        defaultDetails:
            "buildApp:android --device installs the app on a phone that adb can reach, but adb lists none that is ready: no phone is connected, USB debugging is off, the phone has not allowed this computer yet (adb shows it as unauthorized), or ANDROID_SERIAL names a phone that is not connected.",
        suggestedAction:
            "Connect the phone, turn on USB debugging in Developer options, accept the Allow USB debugging prompt on the phone and check that adb devices lists it. Or drop --device to use the emulator.",
    },

    // NATIVE-001..009 are shared by the Android and iOS builds. Their messages and
    // suggested actions are copied into src/native/utils.js NATIVE_ERRORS;
    // test/native/nativeConfig.test.ts keeps the two equal.
    [ERROR_CODES.NATIVE_RELEASE_PRIVATE_HOST]: {
        category: "NATIVE",
        defaultMessage: "Release build points at a local or private host",
        defaultDetails:
            "A release build (buildApp:android --release or buildApp:ios --release) would open a start URL on localhost, a loopback, private (RFC 1918), link-local or .local address, this machine's own address, or a reserved placeholder domain such as example.com. Users' devices cannot reach it, so the store build would open on an error page. The start URL comes from --url, then WEBVIEW_CONFIG.url, then the older LOCAL_IP, port and useHttps keys.",
        suggestedAction:
            "Set WEBVIEW_CONFIG.url to your production origin (e.g. https://shop.acme.com) or pass --url, or set WEBVIEW_CONFIG.allowPrivateHost to true for an internal app on a private network.",
    },
    [ERROR_CODES.NATIVE_INVALID_BUILD_NUMBER]: {
        category: "NATIVE",
        defaultMessage: "Invalid build number",
        defaultDetails:
            "The build number becomes the Android versionCode and the iOS CFBundleVersion. It is the whole minutes since 2024-01-01T00:00:00Z unless CATALYST_BUILD_NUMBER is set, and CATALYST_BUILD_NUMBER is not a whole number from 1 to 2100000000 (the largest value Google Play accepts).",
        suggestedAction:
            "Unset CATALYST_BUILD_NUMBER to use the automatic build number, or set it to a whole number from 1 to 2100000000 that is higher than the last one you uploaded.",
    },
    [ERROR_CODES.NATIVE_PLACEHOLDER_APP_ID]: {
        category: "NATIVE",
        defaultMessage: "Release build uses a placeholder app id",
        defaultDetails:
            "The app id becomes the Android application id and the iOS bundle id, and a store listing is tied to it for good. It is a com.example.* id or one of the template defaults (io.yourname.androidproject, com.catalyst.framework.app, com.debug.webview), or none is set, so the template's default would ship.",
        suggestedAction:
            "Set WEBVIEW_CONFIG.appId in config/config.json to your own reverse-DNS id, e.g. com.acme.shop.",
    },
    [ERROR_CODES.NATIVE_INVALID_URL]: {
        category: "NATIVE",
        defaultMessage: "Invalid production URL",
        defaultDetails:
            "WEBVIEW_CONFIG.url and --url take an origin: an http:// or https:// scheme, a host and an optional port, with no path, query, fragment or user name. HTTPS must use port 443, because the iOS app always loads HTTPS on 443.",
        suggestedAction:
            "Use an origin such as https://shop.acme.com, without a path or a port other than 443.",
    },
    [ERROR_CODES.NATIVE_ANSWER_NEEDS_TERMINAL]: {
        category: "NATIVE",
        defaultMessage: "A step needs your answer and there is no terminal to ask on",
        defaultDetails:
            "Native commands only ask questions when stdin and stdout are terminals and CI is not set. This step needs an answer: --yes confirms installs and downloads, --accept-licenses accepts licences, and creating a signing key always needs a person at a terminal.",
        suggestedAction: "Pass the flag named in the message, or run the command in an interactive terminal.",
    },
    [ERROR_CODES.NATIVE_DEV_SERVER_NOT_ANSWERING]: {
        category: "NATIVE",
        defaultMessage: "The dev server did not answer",
        defaultDetails:
            "A debug build loads the app from the dev server. The CLI started it with catalyst start and waited for it to answer, but it exited, did not answer in time, or is running where the device cannot reach it.",
        suggestedAction:
            "Run npm start on its own to see why the server does not start, then run the build again.",
    },
    [ERROR_CODES.NATIVE_CREDENTIALS_SECRET_INVALID]: {
        category: "NATIVE",
        defaultMessage: "The credentials secret could not be unpacked",
        defaultDetails:
            "CATALYST_ANDROID_CREDENTIALS and CATALYST_IOS_CREDENTIALS hold a base64 gzipped tar of credentials/<platform>/, as printed by catalyst credentials:export. The value is not one, is cut short, or holds links or paths outside the folder.",
        suggestedAction:
            "Run catalyst credentials:export <android|ios> where credentials/<platform>/ exists and paste the whole value into the secret again.",
    },
    [ERROR_CODES.NATIVE_CREDENTIALS_MISSING]: {
        category: "NATIVE",
        defaultMessage: "No credentials to export",
        defaultDetails:
            "catalyst credentials:export packs credentials/<platform>/ in the app root, and that folder is missing or empty. A first release build creates it (the Android upload key), or you add the iOS signing files to it.",
        suggestedAction:
            "Run the command from the app root after a release build has created credentials/<platform>/.",
    },
    [ERROR_CODES.NATIVE_CREDENTIALS_TOO_LARGE]: {
        category: "NATIVE",
        defaultMessage: "Credentials are too large for one secret",
        defaultDetails:
            "A GitHub Actions secret holds at most 48 KB, and credentials/<platform>/ packs to more than that.",
        suggestedAction:
            "Remove files the build does not need from credentials/<platform>/ (only signing keys, profiles and their settings belong there), then export again.",
    },
    [ERROR_CODES.NATIVE_INVALID_APP_ID]: {
        category: "NATIVE",
        defaultMessage: "Invalid app id",
        defaultDetails:
            "The app id (WEBVIEW_CONFIG.appId, android.packageName or ios.bundleIdentifier / appBundleId) is not a valid id for the platform. Android needs a Java package name: two or more dot-separated parts, each starting with a letter and using only letters, digits and _, none a Java keyword. iOS needs two or more parts of letters, digits and -.",
        suggestedAction:
            "Set WEBVIEW_CONFIG.appId in config/config.json to a reverse-DNS id such as com.acme.shop: letters and digits only, each part starting with a letter.",
    },
    [ERROR_CODES.NATIVE_RELEASE_OUTPUT_EXISTS]: {
        category: "NATIVE",
        defaultMessage: "A release with this version and build number already exists",
        defaultDetails:
            "build-output/<platform>/<version>-<build>/ already holds a store artifact. The build number counts whole minutes, so two releases in the same minute get the same number, and a store refuses a build number it has already seen.",
        suggestedAction:
            "Wait a minute and run the release again, or set CATALYST_BUILD_NUMBER to a higher number. To rebuild the same build on purpose, delete that folder first.",
    },
    [ERROR_CODES.RUNTIME_NATIVE_PERMISSION_DENIED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Permission denied",
        defaultDetails: "Required permission was not granted by the user",
        suggestedAction: "Grant permission in device settings and try again",
    },
    [ERROR_CODES.RUNTIME_NATIVE_PERMISSION_REQUIRED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Permission required",
        defaultDetails: "This operation requires additional permissions",
        suggestedAction: "Grant the required permission to continue",
    },
    [ERROR_CODES.RUNTIME_NATIVE_NETWORK_UNAVAILABLE]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "No internet connection",
        defaultDetails: "Network connection is required for this operation",
        suggestedAction: "Check your internet connection and try again",
    },
    [ERROR_CODES.RUNTIME_NATIVE_DOWNLOAD_FAILED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Download failed",
        defaultDetails: "The download could not be completed",
        suggestedAction: "Check your connection and try again",
    },
    [ERROR_CODES.RUNTIME_NATIVE_FILE_NOT_FOUND]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "File not found",
        defaultDetails: "The requested file could not be located",
        suggestedAction: "The file may have been moved or deleted",
    },
    [ERROR_CODES.RUNTIME_NATIVE_FILE_TOO_LARGE]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "File too large",
        defaultDetails: "File exceeds the maximum size limit",
        suggestedAction: "Choose a smaller file or compress the current file",
    },
    [ERROR_CODES.RUNTIME_NATIVE_STORAGE_FULL]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Storage full",
        defaultDetails: "Device storage is full and cannot save the file",
        suggestedAction: "Free up some storage space and try again",
    },
    [ERROR_CODES.RUNTIME_NATIVE_FILE_CORRUPTED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "File corrupted",
        defaultDetails: "The file could not be read or is corrupted",
        suggestedAction: "Try selecting a different file",
    },
    [ERROR_CODES.RUNTIME_NATIVE_OPERATION_CANCELLED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Operation cancelled",
        defaultDetails: "The operation was cancelled by the user",
        suggestedAction: "Try again if you want to complete the operation",
    },
    [ERROR_CODES.RUNTIME_NATIVE_NO_FILE_SELECTED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "No file selected",
        defaultDetails: "No file was selected by the user",
        suggestedAction: "Select a file and try again",
    },
    [ERROR_CODES.RUNTIME_NATIVE_INVALID_FILE_TYPE]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Invalid file type",
        defaultDetails: "The selected file type is not supported",
        suggestedAction: "Choose a file with a supported format",
    },
    [ERROR_CODES.RUNTIME_NATIVE_INVALID_PARAMETERS]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Invalid parameters",
        defaultDetails: "One or more parameters passed to the native call were invalid",
        suggestedAction: "Check the parameters passed to the native API call",
    },
    [ERROR_CODES.RUNTIME_NATIVE_BRIDGE_UNAVAILABLE]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Native feature unavailable",
        defaultDetails: "The native bridge is not available or not initialized",
        suggestedAction: "Use web fallback if available",
    },
    [ERROR_CODES.RUNTIME_NATIVE_FEATURE_UNSUPPORTED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Feature not supported",
        defaultDetails: "This feature is not supported on the current platform",
        suggestedAction: "Try using an alternative method or device",
    },
    [ERROR_CODES.RUNTIME_NATIVE_INTERNAL_ERROR]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "An unexpected error occurred",
        defaultDetails: "An internal error occurred while processing the request",
        suggestedAction: "Try again or contact support if the problem persists",
    },
    [ERROR_CODES.RUNTIME_NATIVE_CAMERA_UNAVAILABLE]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Camera unavailable",
        defaultDetails: "Camera hardware is not available or accessible",
        suggestedAction: "Check if your device has a camera and try again",
    },
    [ERROR_CODES.RUNTIME_NATIVE_CAMERA_IN_USE]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Camera in use",
        defaultDetails: "Camera is being used by another application",
        suggestedAction: "Close other camera apps and try again",
    },

    [ERROR_CODES.RUNTIME_NATIVE_BRIDGE_INVALID_CALLBACK]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Invalid callback interface",
        defaultDetails:
            "The native platform invoked WebBridge.callback() with an interface name that isn't recognized.",
        suggestedAction:
            "Check the interface name against the registered NATIVE_CALLBACKS list; this usually indicates a native/JS version mismatch.",
    },
    [ERROR_CODES.RUNTIME_NATIVE_BRIDGE_HANDLER_NOT_REGISTERED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "No handler registered for this bridge interface",
        defaultDetails:
            "Native sent a callback for this interface, but your webview hasn't registered a handler for it yet.",
        suggestedAction: "Call WebBridge.register() for this interface before native calls arrive.",
    },
    [ERROR_CODES.RUNTIME_NATIVE_BRIDGE_HANDLER_THREW]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "A registered bridge callback handler threw",
        defaultDetails:
            "The JS handler registered for this native callback interface threw an error while processing the callback.",
        suggestedAction: "Fix the error thrown inside the registered handler (see the cause above).",
    },
    [ERROR_CODES.RUNTIME_NATIVE_BRIDGE_INVALID_REGISTRATION]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "Invalid bridge callback registration",
        defaultDetails:
            "WebBridge.register() was called with a non-function callback or an unrecognized interface name.",
        suggestedAction: "Pass a function as the callback and a valid interface name from NATIVE_CALLBACKS.",
    },
    [ERROR_CODES.RUNTIME_NATIVE_BRIDGE_INIT_FAILED]: {
        category: "RUNTIME-NATIVE",
        defaultMessage: "WebBridge could not be initialized",
        defaultDetails: "WebBridge.init() was called outside a browser environment (no `window` available).",
        suggestedAction: "Call WebBridge.init() in a browser environment, before using bridge features.",
    },

    [ERROR_CODES.AI_UPSTREAM_ERROR]: {
        category: "AI",
        defaultMessage: "AI provider request failed",
        defaultDetails:
            "This is a wrapper around a non-2xx response or thrown error from the upstream AI provider (OpenAI/Gemini). See the printed upstream status/message for the actual cause — catalyst-ai does not reinterpret it.",
        suggestedAction:
            "Read the upstream provider error printed above and fix the underlying issue (auth, rate limit, invalid request).",
    },
    [ERROR_CODES.AI_DISABLED]: {
        category: "AI",
        defaultMessage: "AI is disabled",
        defaultDetails: "AI_CONFIG.enabled is not set to true.",
        suggestedAction: "Set AI_CONFIG.enabled=true in your environment configuration.",
    },
    [ERROR_CODES.AI_PROVIDER_NOT_CONFIGURED]: {
        category: "AI",
        defaultMessage: "AI provider not configured",
        defaultDetails:
            "The requested provider is unknown, or has no apiKey configured in AI_CONFIG.providers.",
        suggestedAction: "Add the provider's apiKey to AI_CONFIG.providers, or use a configured provider.",
    },
    [ERROR_CODES.AI_INVALID_REQUEST_BODY]: {
        category: "AI",
        defaultMessage: "Invalid AI request body",
        defaultDetails:
            "The request body is missing a non-empty messages array, or no model could be resolved.",
        suggestedAction: "Pass a non-empty messages array, and either a model or a provider defaultModel.",
    },
    [ERROR_CODES.AI_NATIVE_BRIDGE_UNAVAILABLE]: {
        category: "AI",
        defaultMessage: "Native AI bridge unavailable",
        defaultDetails:
            "window.NativeBridge.initAI or window.WebBridge was not found when useNativeAI mounted.",
        suggestedAction:
            "Update catalyst-core to >=0.2.0, add the native AI module, and call WebBridge.init() before mounting useNativeAI.",
    },
    [ERROR_CODES.AI_NATIVE_STREAM_NOT_READY]: {
        category: "AI",
        defaultMessage: "Native AI stream not ready",
        defaultDetails:
            "generate() was called before the native side reported a ready stream URL (initAI has not fired ON_AI_READY yet).",
        suggestedAction: "Wait for modelReady to become true before calling generate().",
    },
    [ERROR_CODES.AI_NATIVE_REQUEST_FAILED]: {
        category: "AI",
        defaultMessage: "Native AI request failed",
        defaultDetails:
            "The native AI HTTP endpoint returned a non-ok status or reported an error in its response body.",
        suggestedAction: "See the cause above for the native-reported status/message.",
    },
    [ERROR_CODES.AI_NATIVE_CALLBACK_ERROR]: {
        category: "AI",
        defaultMessage: "Native AI reported an error",
        defaultDetails:
            "The native platform invoked ON_AI_ERROR — a failure during model load, init, or inference on the native side, not an HTTP request made by this JS code.",
        suggestedAction: "See the cause above for the native-reported message.",
    },
    [ERROR_CODES.AI_WEB_WORKER_UNAVAILABLE]: {
        category: "AI",
        defaultMessage: "Web AI worker unavailable",
        defaultDetails:
            "Constructing the module Worker for in-browser AI failed — module workers may be unsupported in this browser.",
        suggestedAction: "Use a browser with module Worker support, or fall back to useCloudAI/useNativeAI.",
    },
    [ERROR_CODES.AI_PACKAGE_NOT_INSTALLED]: {
        category: "AI",
        defaultMessage: "catalyst-ai is not installed",
        defaultDetails:
            "An AI hook or request (useAI, useTranscribe, useVision, useAgent, useImageGen, useSpeech, requestImage and the like) was used, but the optional catalyst-ai package cannot be loaded. The rest of catalyst-core works without it.",
        suggestedAction:
            "Run `npm install catalyst-ai` in your app, then rebuild. If it is already installed, check that AI support is enabled in the build (AI_CONFIG.enabled) and that the installed version provides the hook you are calling.",
    },

    [ERROR_CODES.AI_WEB_WORKER_CRASHED]: {
        category: "AI",
        defaultMessage: "Web AI worker crashed",
        defaultDetails:
            "The in-browser AI worker threw during model load or generation (e.g. all device backends failed, or an uncaught exception). See the cause above for the worker's reported message.",
        suggestedAction:
            "Check that the model is compatible with this browser/device, or use useCloudAI/useNativeAI instead.",
    },

    [ERROR_CODES.RUNTIME_WEB_RENDER_FAILED]: {
        category: "RUNTIME-WEB",
        defaultMessage: "Rendering failed on the server",
        defaultDetails:
            "An error was thrown while streaming or rendering the document on the server. This may originate from app code, a third-party dependency, or catalyst-core itself — see the cause above for the actual error.",
        suggestedAction: "See the cause above for the error thrown during rendering.",
    },
    [ERROR_CODES.RUNTIME_WEB_FETCHER_FAILED]: {
        category: "RUNTIME-WEB",
        defaultMessage: "serverFetcher failed",
        defaultDetails:
            "An error was thrown while executing a route's serverFetcher function(s). This may originate from app code, a third-party dependency, or catalyst-core itself — see the cause above for the actual error.",
        suggestedAction: "See the cause above for the error thrown inside serverFetcher.",
    },
    [ERROR_CODES.RUNTIME_WEB_SERVER_SIDE_FUNCTION_FAILED]: {
        category: "RUNTIME-WEB",
        defaultMessage: "App.serverSideFunction failed",
        defaultDetails:
            "An error was thrown while executing the app-level serverSideFunction hook. This may originate from app code, a third-party dependency, or catalyst-core itself — see the cause above for the actual error.",
        suggestedAction: "See the cause above for the error thrown inside serverSideFunction.",
    },
    [ERROR_CODES.RUNTIME_WEB_REQUEST_HANDLING_FAILED]: {
        category: "RUNTIME-WEB",
        defaultMessage: "Failed to handle document request",
        defaultDetails:
            "An unhandled error reached the top level of the SSR request handler. This may originate from app code, a third-party dependency, or catalyst-core itself — see the cause above for the actual error.",
        suggestedAction: "See the cause above for the underlying error.",
    },
}

export function getDefinition(code) {
    if (ERROR_DEFINITIONS[code]) return ERROR_DEFINITIONS[code]
    // Fall back to a generic definition for unrecognized codes, but never
    // inherit the fallback's own category — that would mislabel an unknown
    // code as RUNTIME-NATIVE in verbose/debug output, which is misleading
    // rather than merely imprecise.
    return { ...ERROR_DEFINITIONS[ERROR_CODES.RUNTIME_NATIVE_INTERNAL_ERROR], category: "UNKNOWN" }
}

export function getDocUrl(code) {
    const def = ERROR_DEFINITIONS[code]
    if (!def) return null
    return `${REPO_BLOB_BASE}/${def.category}/${code}.md`
}
