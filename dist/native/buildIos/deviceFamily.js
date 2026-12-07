"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.checkSizedIconsCoverDevices = checkSizedIconsCoverDevices;
exports.hasSizedAppIcons = hasSizedAppIcons;
exports.resolveDeviceFamily = resolveDeviceFamily;
var _fs = _interopRequireDefault(require("fs"));
var _path = _interopRequireDefault(require("path"));
var _utils = require("../utils.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
// WEBVIEW_CONFIG.ios.deviceFamily -> Xcode's TARGETED_DEVICE_FAMILY (1 is
// iPhone, 2 is iPad).
const DEVICE_FAMILIES = {
  iphone: {
    targeted: "1",
    iphone: true,
    ipad: false
  },
  ipad: {
    targeted: "2",
    iphone: false,
    ipad: true
  },
  universal: {
    targeted: "1,2",
    iphone: true,
    ipad: true
  }
};

// The sized icons copyAppIcon (assets.js) picks up from public/ios/appIcons:
// icon-{size}-{scale}, iPhone sizes plus the 1024 marketing icon.
const SIZED_ICON_NAME = /^icon-(?:(?:20x20|29x29|40x40|60x60)-[23]x|1024x1024-1x)$/;
const SIZED_ICON_EXTENSIONS = new Set([".png", ".jpg", ".jpeg"]);

/**
 * The devices the app runs on, from WEBVIEW_CONFIG.ios.deviceFamily. Without
 * the key it is universal, what every build was before the key existed: an
 * app already on the App Store with iPad support cannot drop it.
 *
 * @param {Record<string, any>} [iosConfig]
 * @returns {{ name: "iphone"|"ipad"|"universal", targeted: string, iphone: boolean, ipad: boolean }}
 */
function resolveDeviceFamily(iosConfig = {}) {
  const raw = iosConfig.deviceFamily;
  if (raw === undefined || raw === null) return {
    name: "universal",
    ...DEVICE_FAMILIES.universal
  };
  if (typeof raw !== "string") throw (0, _utils.nativeError)("IOS-016", JSON.stringify(raw));
  const name = raw.trim().toLowerCase();
  if (name === "") return {
    name: "universal",
    ...DEVICE_FAMILIES.universal
  };
  if (Object.hasOwn(DEVICE_FAMILIES, name)) return {
    name,
    ...DEVICE_FAMILIES[name]
  };
  throw (0, _utils.nativeError)("IOS-016", `"${raw}"`);
}

/** True when public/ios/appIcons (searched like copyAppIcon does, subfolders included) holds a sized icon. */
function hasSizedAppIcons(dir) {
  let entries;
  try {
    entries = _fs.default.readdirSync(dir, {
      withFileTypes: true
    });
  } catch {
    return false;
  }
  return entries.some(entry => {
    if (entry.isDirectory()) return hasSizedAppIcons(_path.default.join(dir, entry.name)); // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - dir is the app's own public/ios/appIcons; entry comes from readdirSync on it.
    const {
      name,
      ext
    } = _path.default.parse(entry.name);
    return entry.isFile() && SIZED_ICON_EXTENSIONS.has(ext.toLowerCase()) && SIZED_ICON_NAME.test(name);
  });
}

/**
 * The sized icons in public/ios/appIcons are iPhone sizes only, and App
 * Store Connect rejects an iPad-capable upload without iPad icons. A release
 * for App Store Connect that targets iPad with sized icons fails here
 * (IOS-017), before the archive, not after the upload. buildAppIos.js settles
 * the signing team first, so a signing error (IOS-010) can come before it. Other export
 * methods are not checked by Apple, so they get a warning; debug builds get
 * nothing.
 *
 * @param {{ ipad: boolean }} deviceFamily - from resolveDeviceFamily
 * @param {object} [options]
 * @param {string} [options.appRoot]
 * @param {boolean} [options.release]
 * @param {string} [options.exportMethod] - from resolveExportMethod
 * @param {(message: string, type?: string) => void} [options.log]
 */
function checkSizedIconsCoverDevices(deviceFamily, {
  appRoot = process.cwd(),
  release = false,
  exportMethod,
  log = () => {}
} = {}) {
  if (!release || !deviceFamily.ipad) return;
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app root the build runs in; the rest are fixed literals.
  const iconsDir = _path.default.join(appRoot, "public", "ios", "appIcons");
  if (!hasSizedAppIcons(iconsDir)) return;
  const error = (0, _utils.nativeError)("IOS-017");
  if (exportMethod === "app-store-connect") throw error;
  log(`${error.message}; App Store Connect would reject this build. ${error.hint}`, "warning");
}