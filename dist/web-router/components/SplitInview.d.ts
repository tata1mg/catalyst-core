/**
 * Props for the internal visibility-deferring wrapper. Not part of the public
 * surface: `split()` supplies these from its own options.
 */
interface SplitInviewProps {
    /** Shown while the component is outside the viewport */
    fallback?: any;
    /** Rendered once the placeholder scrolls into view */
    children?: any;
    /** Optional IntersectionObserver options for parity with react-loadable-visibility */
    rootOptions?: any;
    /** Called once when the placeholder enters the viewport */
    onVisible?: () => void;
}
/**
 * Defers rendering of children until the placeholder enters the viewport.
 * Once visible, it stays visible.
 *
 * On the server or when IntersectionObserver is unavailable, children render immediately.
 */
declare const SplitInview: ({ fallback, children, rootOptions, onVisible }: SplitInviewProps) => any;
export default SplitInview;
