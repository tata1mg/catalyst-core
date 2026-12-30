/**
 * Returns data used by the Head component for page rendering.
 */
export const renderStart = ({
  inlineCss,
  deferredRouteInlineCss,
  inlinedCssMarkers,
  jsScripts,
  criticalPreloadLinks,
  deferredPreloadLinks,
  metaTags,
  isBot,
  fetcherData
}) => {
  const publicAssetPath = `${process.env.PUBLIC_STATIC_ASSET_URL}${process.env.PUBLIC_STATIC_ASSET_PATH}`;
  return {
    inlineCss,
    deferredRouteInlineCss,
    inlinedCssMarkers,
    jsScripts,
    criticalPreloadLinks,
    deferredPreloadLinks,
    metaTags,
    isBot,
    publicAssetPath,
    fetcherData
  };
};

/**
 * Returns data used by the Body component for page rendering.
 */
export const renderEnd = (initialState = {}, _res, jsx, errorCode, fetcherData) => {
  return {
    initialState,
    firstFoldCss: "",
    firstFoldJS: "",
    jsx,
    errorCode,
    fetcherData
  };
};
