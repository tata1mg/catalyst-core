import React, { useContext } from "react"
import { PPRRenderContext } from "../../../web-router/components/PPR.jsx"

const DEFAULT_SAFE_AREA = { top: 0, right: 0, bottom: 0, left: 0 }
const DEFAULT_SAFE_AREA_JSON = '{"top":0,"right":0,"bottom":0,"left":0}'

// React does not escape the body of an inline <script>, so a "</script>" inside
// serialized state would end the block early. The JS parser reads \u003c back as
// "<", so the payload the client sees is unchanged.
const serialize = (value: unknown) => {
    const json = JSON.stringify(value)
    return json.includes("<") ? json.replace(/</g, "\\u003c") : json
}

/**
 * Body component which will be used in page component
 * @param {object} jsx - page jsx code
 * @param {number|string} statusCode - document request status code
 * @param {object} initialState - initial state object for redux store
 * @param {object} fetcherData - contains data from executing serverFetcher function
 * @param {boolean} pprShell - PPR route: the state script is written per request after the
 *   resumed app (it holds this request's store), so it must not be part of the shared shell.
 *   Body also reads the PPR phase from context, so a Document that doesn't pass this prop is safe.
 * @param {object} children - contains any child elements defined within the component
 */
export function Body(props) {
    const {
        jsx = "",
        statusCode = "",
        initialState = {},

        fetcherData = {},
        children,
        safeArea = DEFAULT_SAFE_AREA,
        nativeWebView = false,
        pprShell = false,
        nonce,
    } = props
    // Set on every PPR render (shell and resume), whatever props the app's Document passes on.
    const pprContext = useContext(PPRRenderContext)
    const isPPR = pprShell || pprContext !== null

    return (
        <body>
            <script
                nonce={nonce}
                /* eslint-disable-next-line risxss/catch-potential-xss-react */
                dangerouslySetInnerHTML={{
                    __html: `window.__SAFE_AREA_INITIAL__ = ${safeArea === DEFAULT_SAFE_AREA ? DEFAULT_SAFE_AREA_JSON : JSON.stringify(safeArea)}; window.__CATALYST_NATIVE_WEBVIEW__ = ${nativeWebView ? "true" : "false"}`,
                }}
            />
            {process.env.NODE_ENV === "development" && (
                // Base pinned to Vite's resolved base by server/expressServer.js.
                <script
                    type="module"
                    nonce={nonce}
                    src={`${process.env.APP_MOUNT_PATH || ""}/client/index.js`}
                ></script>
            )}
            {jsx}
            {!isPPR && (
                <script
                    nonce={nonce}
                    /* eslint-disable */
                    dangerouslySetInnerHTML={{
                        __html: `
                    window.__INITIAL_STATE__ = ${serialize(initialState)}
                    window.__STATUS_CODE__ = ${JSON.stringify(statusCode || null)}
                    window.__ROUTER_INITIAL_DATA__ = ${serialize(fetcherData)}
            `,
                    }}
                />
            )}

            {children}
        </body>
    )
}
