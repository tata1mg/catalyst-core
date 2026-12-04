import { readFileSync, realpathSync } from "fs"
import path from "path"
import { validateConfigFile, validatePackageJson, validateModuleAlias } from "../../server/utils/validator.js"
import { createError, ERROR_CODES } from "../../errors/index.js"
import { passed, failed, skipped } from "../finding.js"
import { HOOK_CHECKS } from "./hooks.js"
import { HOOKS_DEEP } from "./hooksDeep.js"
import { DEPENDENCY_CHECKS } from "./deps.js"
import { CONFIG_CHECKS } from "./config.js"
import { AUDIT_CHECK } from "./audit.js"

const CONFIG = "config/config.json"
const PACKAGE = "package.json"

/**
 * @param {string} root
 * @param {Record<string, string | undefined>} [env] - the environment Catalyst would start in
 * @returns {import("../finding.js").Project}
 */
export function createProject(root, env = process.env) {
    const cache = new Map()
    return {
        root,
        env,
        readJson(rel) {
            if (!cache.has(rel)) {
                try {
                    cache.set(rel, {
                        value: JSON.parse(readFileSync(path.join(root, rel), "utf8")),
                        error: null,
                    })
                } catch (error) {
                    cache.set(rel, { value: null, error })
                }
            }
            return cache.get(rel)
        },
        resolvePackage(name, from = root) {
            const key = `${from}\0${name}`
            if (!cache.has(key)) cache.set(key, findPackage(name, from))
            return cache.get(key)
        },
    }
}

// Node's lookup for a bare import: node_modules/<name> in `from`, then in each
// parent. Reads package.json directly, so a package whose "exports" hides it
// still counts as installed.
function findPackage(name, from) {
    for (let dir = from; ; dir = path.dirname(dir)) {
        const pkgDir = path.join(dir, "node_modules", name)
        try {
            const manifest = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8"))
            const realDir = realpathSync(pkgDir)
            return {
                dir: pkgDir,
                realDir,
                manifest,
                linked: !realDir.split(path.sep).includes("node_modules"),
            }
        } catch (error) {
            if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error
        }
        if (path.dirname(dir) === dir) return null
    }
}

/**
 * @type {import("../finding.js").Check[]}
 */
export const CHECKS = [
    {
        id: "config",
        tier: "preflight",
        severity: "error",
        run(project) {
            const cfg = project.readJson(CONFIG)
            if (cfg.error) {
                const unparsable = cfg.error.code !== "ENOENT"
                const error = createError(ERROR_CODES.PREFLIGHT_CONFIG_MISSING, {
                    details: unparsable
                        ? `config/config.json could not be parsed: ${cfg.error.message}`
                        : `config/config.json not found at ${path.join(project.root, CONFIG)}`,
                    ...(unparsable && {
                        message: "config/config.json is not valid JSON",
                        suggestedAction: "Fix the JSON syntax in config/config.json at the position shown.",
                    }),
                })
                return [failed(this, error, { file: CONFIG })]
            }
            const error = validateConfigFile(cfg.value)
            return [
                error
                    ? failed(this, error, { file: CONFIG })
                    : passed(this, "config/config.json has every required key"),
            ]
        },
    },
    {
        id: "package-json",
        tier: "preflight",
        severity: "error",
        run(project) {
            const pkg = project.readJson(PACKAGE)
            const missing = pkg.error?.code === "ENOENT"
            const error = pkg.error
                ? createError(
                      missing
                          ? ERROR_CODES.PREFLIGHT_PACKAGE_JSON_MISSING
                          : ERROR_CODES.PREFLIGHT_PACKAGE_JSON_INVALID,
                      {
                          details: missing
                              ? `package.json not found at ${path.join(project.root, PACKAGE)} — run this command from the project root`
                              : `package.json could not be parsed: ${pkg.error.message}`,
                      }
                  )
                : validatePackageJson(pkg.value)
            return [error ? failed(this, error, { file: PACKAGE }) : passed(this, "package.json is valid")]
        },
    },
    {
        id: "module-aliases",
        tier: "preflight",
        severity: "error",
        run(project) {
            const pkg = project.readJson(PACKAGE)
            if (pkg.error)
                return [skipped(this, "Module aliases not checked: package.json could not be read")]
            const error = validateModuleAlias(pkg.value._moduleAliases ?? pkg.value.moduleAliases)
            return [
                error
                    ? failed(this, error, { file: PACKAGE })
                    : passed(this, "package.json defines every required module alias"),
            ]
        },
    },
    ...HOOK_CHECKS,
    HOOKS_DEEP,
    ...DEPENDENCY_CHECKS,
    ...CONFIG_CHECKS,
    AUDIT_CHECK,
]
