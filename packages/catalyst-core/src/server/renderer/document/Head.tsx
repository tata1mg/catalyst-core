import React from "react"
import FastRefresh from "../../../vite/FastRefresh.jsx"

/**
 * Head component — inlines critical CSS as <style> and renders JS as <script type="module">.
 * Critical CSS is small (~15-25KB) thanks to natural Vite code-splitting.
 * Route-cached deferred CSS is inlined here on repeat visits; new deferred CSS still appends after body.
 */
export function Head(props) {
    const {
        inlineCss,
        deferredRouteInlineCss,
        inlinedCssMarkers,
        jsScripts,
        criticalPreloadLinks,
        deferredPreloadLinks,
        metaTags,
        isBot,
        publicAssetPath,
        nonce,
        children,
    } = props

    return (
        <head>
            <meta charSet="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            {process.env.NODE_ENV === "development" && <FastRefresh nonce={nonce} />}

            {publicAssetPath && <link rel="preconnect" href={publicAssetPath} />}
            {publicAssetPath && <link rel="dns-prefetch" href={publicAssetPath} />}
            {!isBot && criticalPreloadLinks}
            {/* Always-loaded static imports + warm-cache modulepreloads from prior SSRs (URLs not in critical scripts) */}
            {!isBot && deferredPreloadLinks}
            {/* Only the title is owned here. Non-title tags are rendered by <MetaTag /> inside the app tree,
                which React 19 hoists into <head>; rendering them here too would duplicate them and leave
                stale copies after client navigation (the client only hydrates #app). */}
            {Array.isArray(metaTags) && metaTags.filter((tag) => tag?.type === "title")}

            {/* Inline critical CSS — prevents FOUC/CLS */}
            {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml - inlineCss is compiled CSS read from disk (readCssFromDisk), sourced from the app's own build output, never from request/user input. */}
            {inlineCss && <style dangerouslySetInnerHTML={{ __html: inlineCss }} />}

            {/* Deferred CSS from prior SSRs on this route — avoids late layout from post-body <style> */}
            {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml - deferredRouteInlineCss is compiled CSS read from disk (readCssFromDisk), sourced from the app's own build output, never from request/user input. */}
            {deferredRouteInlineCss && <style dangerouslySetInnerHTML={{ __html: deferredRouteInlineCss }} />}

            {/* Disabled links for the CSS inlined above, so Vite's preload helper does not download it again */}
            {!isBot && inlinedCssMarkers}

            {/* JS modules */}
            {!isBot && jsScripts}

            {children}
        </head>
    )
}
