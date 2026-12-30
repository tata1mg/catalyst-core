import React from "react";
/**
 * Head component — inlines critical CSS as <style> and renders JS as <script type="module">.
 * Critical CSS is small (~15-25KB) thanks to natural Vite code-splitting.
 * Route-cached deferred CSS is inlined here on repeat visits; new deferred CSS still appends after body.
 */
export declare function Head(props: any): React.JSX.Element;
