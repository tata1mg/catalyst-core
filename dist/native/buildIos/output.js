"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
Object.defineProperty(exports, "artifactBaseName", {
  enumerable: true,
  get: function () {
    return _releaseOutput.artifactBaseName;
  }
});
exports.releaseOutputDir = releaseOutputDir;
var _path = _interopRequireDefault(require("path"));
var _releaseOutput = require("../releaseOutput.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
/**
 * Where a release writes its IPA and dSYMs: <app>/build-output/ios/<version>-<build>,
 * with the version from package.json and the build number from
 * nativeConfig.js resolveAppVersion (the same pair as CFBundleShortVersionString
 * and CFBundleVersion). Outside build/, which `catalyst build` deletes.
 *
 * @param {string} appRoot
 * @param {{ versionName?: string, buildNumber: number }} version
 */
function releaseOutputDir(appRoot, version) {
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the local app; the folder name is sanitised.
  return _path.default.resolve(appRoot, "build-output", "ios", (0, _releaseOutput.releaseFolderName)(version));
}