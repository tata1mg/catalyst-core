"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.ErrorBoundary = void 0;
exports.addBreadcrumb = addBreadcrumb;
exports.captureException = captureException;
exports.captureMessage = captureMessage;
exports.default = void 0;
exports.init = init;
var _react = _interopRequireDefault(require("react"));
var _jsxRuntime = require("react/jsx-runtime");
function _interopRequireDefault(e) { return e && e.__esModule ? e : { default: e }; }
let sentryInitialized = false;
function getSentryInstance() {
  let instance = null;
  const isServer = typeof window === "undefined";
  if (isServer) {
    try {
      const sentryNodeModule = "@sentry/node";
      // eslint-disable-next-line security/detect-eval-with-expression, no-eval
      instance = eval(`require("${sentryNodeModule}")`);
    } catch (error) {
      console.warn("Failed to load @sentry/node:", error.message);
      return null;
    }
  } else {
    try {
      instance = require("@sentry/react");
    } catch (error) {
      console.warn("Failed to load @sentry/react:", error.message);
      return null;
    }
  }
  return instance;
}
const Sentry = getSentryInstance();

/** @docs export:catalyst-core/sentry:init */
function init() {
  if (sentryInitialized) {
    console.warn("Sentry has already been initialized");
    return;
  }
  let sentryConfig = process.env.SENTRY_CONFIG;
  if (!sentryConfig) {
    console.warn("Sentry configuration not found, skipping initialization");
    return;
  }
  try {
    sentryConfig = JSON.parse(sentryConfig);
  } catch (error) {
    console.warn("Invalid sentry configuration", error);
  }
  const isServer = typeof window === "undefined";
  if (!sentryConfig.dsn) {
    console.warn("Sentry DSN not found in configuration, skipping initialization");
    return;
  }
  try {
    if (isServer) {
      Sentry.init({
        dsn: sentryConfig.dsn,
        tracesSampleRate: sentryConfig.tracesSampleRate || 1.0,
        ...sentryConfig.serverOptions
      });
    } else {
      Sentry.init({
        dsn: sentryConfig.dsn,
        tracesSampleRate: sentryConfig.tracesSampleRate || 1.0,
        ...sentryConfig.clientOptions
      });
    }
    sentryInitialized = true;
  } catch (error) {
    console.error("Failed to initialize Sentry:", error.message);
    return;
  }
}

/** @docs export:catalyst-core/sentry:captureException */
function captureException(error, context = {}) {
  Sentry.captureException(error, context);
}

/** @docs export:catalyst-core/sentry:captureMessage */
function captureMessage(message, level = "info") {
  Sentry.captureMessage(message, level);
}

/** @docs export:catalyst-core/sentry:addBreadcrumb */
function addBreadcrumb(breadcrumb) {
  Sentry.addBreadcrumb(breadcrumb);
}

/** @docs export:catalyst-core/sentry:ErrorBoundary */
class ErrorBoundary extends _react.default.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false
    };
  }
  static getDerivedStateFromError() {
    return {
      hasError: true
    };
  }
  componentDidCatch(error, errorInfo) {
    captureException(error, {
      componentStack: errorInfo.componentStack
    });
  }
  render() {
    if (this.state.hasError) {
      // eslint-disable-next-line react/prop-types
      if (this.props.fallback) {
        // eslint-disable-next-line react/prop-types
        return this.props.fallback;
      }
      return /*#__PURE__*/(0, _jsxRuntime.jsx)("h1", {
        children: "Something went wrong."
      });
    }

    // eslint-disable-next-line react/prop-types
    return this.props.children;
  }
}

/** @docs export:catalyst-core/sentry:default */
exports.ErrorBoundary = ErrorBoundary;
var _default = exports.default = {
  init,
  captureException,
  captureMessage,
  addBreadcrumb
};
