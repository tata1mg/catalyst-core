"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.DEFAULT_VERSION_NAME = exports.BUILD_OUTPUT_DIR = void 0;
exports.artifactBaseName = artifactBaseName;
exports.assertReleaseFolderFree = assertReleaseFolderFree;
exports.ensureBuildOutputIgnore = ensureBuildOutputIgnore;
exports.releaseFolderName = releaseFolderName;
var _fs = _interopRequireDefault(require("fs"));
var _path = _interopRequireDefault(require("path"));
var _utils = require("./utils.js");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
// What both platforms share about a release's output folder,
// build-output/<platform>/<version>-<build>/: the file-name-safe names and
// the guard against writing over an earlier release.

/** The folder in the app that the CLI writes builds to, unless a config sets an output path. */
const BUILD_OUTPUT_DIR = exports.BUILD_OUTPUT_DIR = "build-output";

/** The version a release reports when package.json has none: what both shells ship then. */
const DEFAULT_VERSION_NAME = exports.DEFAULT_VERSION_NAME = "1.0.0";

/** A file-name-safe version of a name for the release artifacts. */
function artifactBaseName(name) {
  const safe = String(name || "").trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return safe || "app";
}

/**
 * The folder name for one release: `<version>-<build>`.
 *
 * @param {{ versionName?: string, buildNumber: number | string }} version - resolveNativeConfig().version
 */
function releaseFolderName(version) {
  return `${artifactBaseName(version?.versionName || DEFAULT_VERSION_NAME)}-${version?.buildNumber}`;
}

/**
 * Fail before building when the release folder already holds a store
 * artifact (NATIVE-011): two releases in the same minute get the same build
 * number, and the second would overwrite the first.
 *
 * @param {string} dir - the release folder
 * @param {string[]} extensions - the artifact types, e.g. [".aab"] or [".ipa"]
 */
function assertReleaseFolderFree(dir, extensions) {
  let entries = [];
  try {
    entries = _fs.default.readdirSync(dir);
  } catch (error) {
    return;
  }
  const existing = entries.find(name => extensions.some(ext => name.toLowerCase().endsWith(ext)));
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - existing comes from readdirSync of dir.
  if (existing) throw (0, _utils.nativeError)("NATIVE-011", _path.default.join(dir, existing));
}

/**
 * Give <app>/build-output/ its own `*` .gitignore before an artifact is
 * written inside it, so an app whose .gitignore predates the build-output/
 * entry never commits a bundle or an APK. An existing .gitignore is left as
 * it is, and a folder outside build-output/ (android.outputPath) is left alone.
 *
 * @param {string} target - the folder an artifact is about to be written to
 * @param {string} [appRoot]
 * @returns {string | null} the .gitignore path, or null when `target` is outside build-output/
 */
function ensureBuildOutputIgnore(target, appRoot = process.cwd()) {
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app being built.
  const root = _path.default.resolve(appRoot, BUILD_OUTPUT_DIR);
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - appRoot is the app being built; the result is checked to stay inside build-output/.
  const relative = _path.default.relative(root, _path.default.resolve(appRoot, target));
  if (relative === ".." || relative.startsWith(`..${_path.default.sep}`) || _path.default.isAbsolute(relative)) return null;
  _fs.default.mkdirSync(root, {
    recursive: true
  });
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal - root is <app>/build-output.
  const file = _path.default.join(root, ".gitignore");
  try {
    // "wx": create it only when it is not there, in one step.
    _fs.default.writeFileSync(file, "*\n", {
      flag: "wx"
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  return file;
}