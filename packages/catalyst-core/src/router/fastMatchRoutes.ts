import type { RouteMatch, RouteObject } from "react-router"

// Compiled two-tier route matcher matching React Router v7's exact semantics
// (flattenRoutes, explodeOptionalSegments, computeScore, rankRouteBranches,
// compareIndexes, compilePath, stripBasename, decodePath) while caching the
// compiled route table per `routes` array reference via WeakMap.

const paramRe = /^:[\w-]+$/
const dynamicSegmentValue = 3
const indexRouteValue = 2
const emptySegmentValue = 1
const staticSegmentValue = 10
const splatPenalty = -2
const isSplat = (s: string) => s === "*"

interface CompiledParam {
    paramName: string
    isOptional?: boolean
}

interface CompiledMeta {
    relativePath: string
    caseSensitive: boolean
    childrenIndex: number
    route: RouteObject
    matcher: RegExp
    compiledParams: CompiledParam[]
}

interface CompiledBranch {
    path: string
    score: number
    routesMeta: CompiledMeta[]
    indexPath: number[]
    isStatic: boolean
    caseSensitive: boolean
    hasSplat: boolean
    firstSeg: string | null // null => wildcard / dynamic / empty / splat / root
}

interface StaticTemplate {
    matches: {
        pathname: string
        pathnameBase: string
        route: RouteObject
    }[]
    indexPath: number[]
}

interface CompiledRoutes {
    branches: CompiledBranch[]
    staticMap: Map<string, StaticTemplate>
    caseSensitiveStaticMap: Map<string, StaticTemplate>
    prefixBuckets: Map<string, CompiledBranch[]>
    fallbackBranches: CompiledBranch[]
}

export interface FastMatchResult {
    matches: RouteMatch[]
    indexPath: number[]
}

const compiledCache = new WeakMap<RouteObject[], CompiledRoutes>()

const joinPaths = (paths: string[]): string => paths.join("/").replace(/\/\/+/g, "/")
const normalizePathname = (pathname: string): string => pathname.replace(/\/+$/, "").replace(/^\/*/, "/")

function removeTrailingSlash(str: string, minLength = 0): string {
    let end = str.length
    while (end > minLength && str.charCodeAt(end - 1) === 47) {
        end--
    }
    return end === str.length ? str : str.slice(0, end)
}

function explodeOptionalSegments(routePath: string): string[] {
    const segments = routePath.split("/")
    if (segments.length === 0) return []
    const [first, ...rest] = segments
    const isOptional = first.endsWith("?")
    const required = first.replace(/\?$/, "")
    if (rest.length === 0) {
        return isOptional ? [required, ""] : [required]
    }
    const restExploded = explodeOptionalSegments(rest.join("/"))
    const result: string[] = []
    result.push(...restExploded.map((subpath) => (subpath === "" ? required : [required, subpath].join("/"))))
    if (isOptional) {
        result.push(...restExploded)
    }
    return result.map((exploded) => (routePath.startsWith("/") && exploded === "" ? "/" : exploded))
}

function computeScore(routePath: string, index?: boolean): number {
    const segments = routePath.split("/")
    let initialScore = segments.length
    if (segments.some(isSplat)) {
        initialScore += splatPenalty
    }
    if (index) {
        initialScore += indexRouteValue
    }
    return segments
        .filter((s) => !isSplat(s))
        .reduce(
            (score, segment) =>
                score +
                (paramRe.test(segment)
                    ? dynamicSegmentValue
                    : segment === ""
                      ? emptySegmentValue
                      : staticSegmentValue),
            initialScore
        )
}

function compareIndexes(a: number[], b: number[]): number {
    const siblings = a.length === b.length && a.slice(0, -1).every((n, i) => n === b[i])
    return siblings ? a[a.length - 1] - b[b.length - 1] : 0
}

function compilePath(routePath: string, caseSensitive = false, end = true): [RegExp, CompiledParam[]] {
    const params: CompiledParam[] = []
    let regexpSource =
        "^" +
        routePath
            .replace(/\/*\*?$/, "")
            .replace(/^\/*/, "/")
            .replace(/[\\.*+^${}|()[\]]/g, "\\$&")
            .replace(/\/:([\w-]+)(\?)?/g, (match, paramName, isOptional, index, str) => {
                params.push({ paramName, isOptional: isOptional != null })
                if (isOptional) {
                    const nextChar = str.charAt(index + match.length)
                    if (nextChar && nextChar !== "/") {
                        return "/([^\\/]*)"
                    }
                    return "(?:/([^\\/]*))?"
                }
                return "/([^\\/]+)"
            })
            .replace(/\/([\w-]+)\?(\/|$)/g, "(/$1)?$2")
    if (routePath.endsWith("*")) {
        params.push({ paramName: "*" })
        regexpSource += routePath === "*" || routePath === "/*" ? "(.*)$" : "(?:\\/(.+)|\\/*)$"
    } else if (end) {
        regexpSource += "\\/*$"
    } else if (routePath !== "" && routePath !== "/") {
        regexpSource += "(?:(?=\\/|$))"
    }
    const matcher = new RegExp(regexpSource, caseSensitive ? undefined : "i")
    return [matcher, params]
}

function getFirstStaticSegment(branchPath: string): string | null {
    if (!branchPath || branchPath === "/") return null
    const start = branchPath.charCodeAt(0) === 47 ? 1 : 0
    if (start >= branchPath.length) return null
    const slashIdx = branchPath.indexOf("/", start)
    const seg = slashIdx === -1 ? branchPath.slice(start) : branchPath.slice(start, slashIdx)
    if (!seg || seg.charCodeAt(0) === 58 /* : */ || seg.includes("*") || seg.includes("?")) {
        return null
    }
    return seg.toLowerCase()
}

function flattenRoutes(
    routes: RouteObject[],
    branches: CompiledBranch[] = [],
    parentsMeta: Omit<CompiledMeta, "matcher" | "compiledParams">[] = [],
    parentPath = "",
    hasParentOptional = false
): CompiledBranch[] {
    const flattenRoute = (
        route: RouteObject,
        index: number,
        hasParentOptionalSegments = hasParentOptional,
        relativePath?: string
    ) => {
        const meta = {
            relativePath: relativePath === undefined ? route.path || "" : relativePath,
            caseSensitive: route.caseSensitive === true,
            childrenIndex: index,
            route,
        }
        if (meta.relativePath.startsWith("/")) {
            if (!meta.relativePath.startsWith(parentPath) && hasParentOptionalSegments) {
                return
            }
            if (!meta.relativePath.startsWith(parentPath)) {
                throw new Error(
                    `Absolute route path "${meta.relativePath}" nested under path "${parentPath}" is not valid. An absolute child route path must start with the combined path of all its parent routes.`
                )
            }
            meta.relativePath = meta.relativePath.slice(parentPath.length)
        }
        const fullPath = joinPaths([parentPath, meta.relativePath])
        const routesMeta = parentsMeta.concat(meta)
        if (route.children && route.children.length > 0) {
            if (route.index === true) {
                throw new Error(
                    `Index routes must not have child routes. Please remove all child routes from route path "${fullPath}".`
                )
            }
            flattenRoutes(route.children, branches, routesMeta, fullPath, hasParentOptionalSegments)
        }
        if (route.path == null && !route.index) {
            return
        }
        const compiledMeta: CompiledMeta[] = routesMeta.map((m, i) => {
            const [matcher, compiledParams] = compilePath(
                m.relativePath,
                m.caseSensitive,
                i === routesMeta.length - 1
            )
            return {
                ...m,
                matcher,
                compiledParams,
            }
        })
        const hasDynamicOrOptionalOrSplat =
            fullPath.includes(":") ||
            fullPath.includes("*") ||
            fullPath.includes("?") ||
            compiledMeta.some((m) => m.compiledParams.length > 0)
        const anyCaseSensitive = compiledMeta.some((m) => m.caseSensitive)
        const firstSeg = getFirstStaticSegment(fullPath)
        branches.push({
            path: fullPath,
            score: computeScore(fullPath, route.index),
            routesMeta: compiledMeta,
            indexPath: compiledMeta.map((m) => m.childrenIndex),
            isStatic: !hasDynamicOrOptionalOrSplat,
            caseSensitive: anyCaseSensitive,
            hasSplat: fullPath.includes("*"),
            firstSeg,
        })
    }

    for (let index = 0; index < routes.length; index++) {
        const route = routes[index]
        if (route.path === "" || !route.path?.includes("?")) {
            flattenRoute(route, index)
        } else {
            for (const exploded of explodeOptionalSegments(route.path)) {
                flattenRoute(route, index, true, exploded)
            }
        }
    }
    return branches
}

function matchPathWithCompiled(
    pathname: string,
    matcher: RegExp,
    compiledParams: CompiledParam[]
): { params: Record<string, string | undefined>; pathname: string; pathnameBase: string } | null {
    const match = matcher.exec(pathname)
    if (!match) return null
    const matchedPathname = match[0]
    let pathnameBase = removeTrailingSlash(matchedPathname, 1)
    const params: Record<string, string | undefined> = {}
    for (let i = 0; i < compiledParams.length; i++) {
        const { paramName, isOptional } = compiledParams[i]
        const value = match[i + 1]
        if (paramName === "*") {
            const splatValue = value || ""
            pathnameBase = removeTrailingSlash(
                matchedPathname.slice(0, matchedPathname.length - splatValue.length),
                1
            )
        }
        if (isOptional && !value) {
            params[paramName] = undefined
        } else if (value && value.includes("%2F")) {
            params[paramName] = value.replace(/%2F/g, "/")
        } else {
            params[paramName] = value || ""
        }
    }
    return { params, pathname: matchedPathname, pathnameBase }
}

function matchBranch(branch: CompiledBranch, pathname: string): RouteMatch[] | null {
    const { routesMeta } = branch
    const metaLen = routesMeta.length
    const matchedParams: Record<string, string | undefined> = {}
    let matchedPathname = "/"
    const matches = new Array<RouteMatch>(metaLen)

    for (let i = 0; i < metaLen; i++) {
        const meta = routesMeta[i]
        const remainingPathname =
            matchedPathname === "/" ? pathname : pathname.slice(matchedPathname.length) || "/"
        const match = matchPathWithCompiled(remainingPathname, meta.matcher, meta.compiledParams)
        if (!match) return null
        if (meta.compiledParams.length > 0) {
            Object.assign(matchedParams, match.params)
        }
        const mPath =
            matchedPathname === "/" ? joinPaths(["/", match.pathname]) : joinPaths([matchedPathname, match.pathname])
        const mBase = normalizePathname(
            matchedPathname === "/"
                ? joinPaths(["/", match.pathnameBase])
                : joinPaths([matchedPathname, match.pathnameBase])
        )
        matches[i] = {
            params: matchedParams,
            pathname: mPath,
            pathnameBase: mBase,
            route: meta.route,
        }
        if (match.pathnameBase !== "/") {
            matchedPathname =
                matchedPathname === "/"
                    ? joinPaths(["/", match.pathnameBase])
                    : joinPaths([matchedPathname, match.pathnameBase])
        }
    }
    return matches
}

function compileRoutes(routes: RouteObject[]): CompiledRoutes {
    const branches = flattenRoutes(routes)
    branches.sort((a, b) =>
        a.score !== b.score ? b.score - a.score : compareIndexes(a.indexPath, b.indexPath)
    )

    // Collect distinct static first segments for bucketed Tier 2 dispatch
    const prefixSet = new Set<string>()
    for (let i = 0; i < branches.length; i++) {
        const seg = branches[i].firstSeg
        if (seg !== null) prefixSet.add(seg)
    }

    const prefixBuckets = new Map<string, CompiledBranch[]>()
    const fallbackBranches: CompiledBranch[] = []
    for (const seg of prefixSet) {
        prefixBuckets.set(seg, [])
    }

    for (let i = 0; i < branches.length; i++) {
        const branch = branches[i]
        if (branch.firstSeg !== null) {
            prefixBuckets.get(branch.firstSeg)!.push(branch)
        } else {
            fallbackBranches.push(branch)
            // Keep exact global rank order by inserting fallback branches into every bucket
            for (const bucket of prefixBuckets.values()) {
                bucket.push(branch)
            }
        }
    }

    // Tier 1: Static lookup maps — only insert a static branch if no higher-ranked
    // branch already matches that exact canonical path (guarantees exact precedence
    // even with mixed caseSensitive / wildcard / sibling routes).
    const staticMap = new Map<string, StaticTemplate>()
    const caseSensitiveStaticMap = new Map<string, StaticTemplate>()

    for (let i = 0; i < branches.length; i++) {
        const branch = branches[i]
        if (!branch.isStatic || branch.hasSplat) continue
        // Skip paths containing "%" to avoid decoded/raw ambiguities at compile time
        if (branch.path.includes("%")) continue
        const normalizedPath = branch.path === "" ? "/" : branch.path
        const canonicalKey = normalizedPath.length > 1 ? removeTrailingSlash(normalizedPath, 1) : normalizedPath
        const testMatch = matchBranch(branch, canonicalKey)
        if (!testMatch) continue

        // Verify this branch actually wins against all higher-ranked branches
        let winner = true
        for (let j = 0; j < i; j++) {
            if (matchBranch(branches[j], canonicalKey) !== null) {
                winner = false
                break
            }
        }
        if (!winner) continue

        const template: StaticTemplate = {
            matches: testMatch.map((m) => ({
                pathname: m.pathname,
                pathnameBase: m.pathnameBase,
                route: m.route,
            })),
            indexPath: branch.indexPath,
        }

        if (branch.caseSensitive) {
            if (!caseSensitiveStaticMap.has(canonicalKey)) {
                caseSensitiveStaticMap.set(canonicalKey, template)
            }
        } else {
            const lowerKey = canonicalKey.toLowerCase()
            if (!staticMap.has(lowerKey) && !caseSensitiveStaticMap.has(canonicalKey)) {
                // Only add to case-insensitive fast map if no earlier case-sensitive branch
                // shares the same lowercased path (which could differ by casing).
                let csConflict = false
                for (let j = 0; j < i; j++) {
                    const prev = branches[j]
                    if (prev.caseSensitive && prev.isStatic) {
                        const prevKey =
                            prev.path.length > 1 ? removeTrailingSlash(prev.path, 1) : prev.path || "/"
                        if (prevKey.toLowerCase() === lowerKey) {
                            csConflict = true
                            break
                        }
                    }
                }
                if (!csConflict) {
                    staticMap.set(lowerKey, template)
                }
            }
        }
    }

    return { branches, staticMap, caseSensitiveStaticMap, prefixBuckets, fallbackBranches }
}

function getCompiled(routes: RouteObject[]): CompiledRoutes {
    let compiled = compiledCache.get(routes)
    if (!compiled) {
        compiled = compileRoutes(routes)
        compiledCache.set(routes, compiled)
    }
    return compiled
}

function extractRawPathname(locationArg: string | { pathname?: string }): string {
    if (typeof locationArg !== "string") {
        return locationArg?.pathname || "/"
    }
    const qIdx = locationArg.indexOf("?")
    const hIdx = locationArg.indexOf("#")
    let end = locationArg.length
    if (qIdx !== -1 && qIdx < end) end = qIdx
    if (hIdx !== -1 && hIdx < end) end = hIdx
    return end === 0 ? "/" : end === locationArg.length ? locationArg : locationArg.slice(0, end) || "/"
}

function stripBasename(pathname: string, basename: string): string | null {
    if (basename === "/") return pathname
    if (!pathname.toLowerCase().startsWith(basename.toLowerCase())) {
        return null
    }
    const startIndex = basename.endsWith("/") ? basename.length - 1 : basename.length
    const nextChar = pathname.charAt(startIndex)
    if (nextChar && nextChar !== "/") {
        return null
    }
    return pathname.slice(startIndex) || "/"
}

function decodePath(value: string): string {
    if (!value.includes("%")) return value
    try {
        const parts = value.split("/")
        for (let i = 0; i < parts.length; i++) {
            const p = parts[i]
            if (p.includes("%")) {
                parts[i] = decodeURIComponent(p).replace(/\//g, "%2F")
            }
        }
        return parts.join("/")
    } catch {
        return value
    }
}

function instantiateTemplate(template: StaticTemplate): FastMatchResult {
    const src = template.matches
    const params: Record<string, string | undefined> = {}
    const matches = new Array<RouteMatch>(src.length)
    for (let i = 0; i < src.length; i++) {
        const m = src[i]
        matches[i] = {
            params,
            pathname: m.pathname,
            pathnameBase: m.pathnameBase,
            route: m.route,
        }
    }
    return { matches, indexPath: template.indexPath }
}

/**
 * Match routes against `locationArg` using the cached two-tier compiled matcher,
 * returning both `matches` and `indexPath` (the `childrenIndex` trail from root to leaf).
 */
export function fastMatchRoutesWithPath(
    routes: RouteObject[],
    locationArg: string | { pathname?: string },
    basename = "/"
): FastMatchResult | null {
    const rawPathname = extractRawPathname(locationArg)
    const stripped = basename === "/" ? rawPathname : stripBasename(rawPathname, basename)
    if (stripped == null) return null

    const decoded = stripped.includes("%") ? decodePath(stripped) : stripped
    const compiled = getCompiled(routes)

    // Tier 1: O(1) static lookup for exact canonical paths (no trailing/double slashes)
    if (decoded.length > 0 && decoded.charCodeAt(0) === 47 && !decoded.includes("//")) {
        const hasTrailingSlash = decoded.length > 1 && decoded.charCodeAt(decoded.length - 1) === 47
        if (!hasTrailingSlash) {
            const csHit = compiled.caseSensitiveStaticMap.get(decoded)
            if (csHit) return instantiateTemplate(csHit)
            const ciHit = compiled.staticMap.get(decoded)
            if (ciHit) return instantiateTemplate(ciHit)
            // Case-insensitive match preserving caller's original pathname casing
            const ciLowerHit = compiled.staticMap.get(decoded.toLowerCase())
            if (ciLowerHit) {
                const res = instantiateTemplate(ciLowerHit)
                const last = res.matches[res.matches.length - 1]
                if (last && last.pathname.toLowerCase() === decoded.toLowerCase()) {
                    return {
                        matches: res.matches.map((m) => {
                            const len = m.pathname.length
                            const origPath = decoded.slice(0, len)
                            const baseLen = m.pathnameBase.length
                            const origBase = decoded.slice(0, baseLen)
                            return { ...m, pathname: origPath, pathnameBase: origBase }
                        }),
                        indexPath: res.indexPath,
                    }
                }
                return res
            }
        }
    }

    // Tier 2: First-segment bucketed linear scan in exact global rank order
    let candidates = compiled.fallbackBranches
    if (decoded.length > 1 && decoded.charCodeAt(0) === 47) {
        const slashIdx = decoded.indexOf("/", 1)
        const firstSeg = (slashIdx === -1 ? decoded.slice(1) : decoded.slice(1, slashIdx)).toLowerCase()
        const bucket = compiled.prefixBuckets.get(firstSeg)
        if (bucket) candidates = bucket
    }

    for (let i = 0; i < candidates.length; i++) {
        const branch = candidates[i]
        const matches = matchBranch(branch, decoded)
        if (matches !== null) {
            return { matches, indexPath: branch.indexPath }
        }
    }
    return null
}

/**
 * Drop-in accelerated replacement for React Router's `matchRoutes`.
 */
export function fastMatchRoutes(
    routes: RouteObject[],
    locationArg: string | { pathname?: string },
    basename = "/"
): RouteMatch[] | null {
    const res = fastMatchRoutesWithPath(routes, locationArg, basename)
    return res ? res.matches : null
}
