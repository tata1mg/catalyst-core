import React from "react";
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
export declare function Body(props: any): React.JSX.Element;
