/** Device safe-area insets in CSS pixels. Every value is non-negative. */
export interface SafeAreaInsets {
    top: number;
    right: number;
    bottom: number;
    left: number;
}
export declare const DEFAULT_INSETS: SafeAreaInsets;
export declare const getSafeAreaFromGlobal: () => SafeAreaInsets | null;
export declare const setSafeAreaGlobal: (insets: any) => SafeAreaInsets;
export declare const getSafeArea: () => SafeAreaInsets;
