export type JsonType = "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";
export interface Schema {
    type?: JsonType | JsonType[];
    description?: string;
    properties?: Record<string, Schema>;
    required?: string[];
    items?: Schema;
    enum?: unknown[];
    /** Shorthand for a type that may also be null (a value the page does not show). */
    nullable?: boolean;
}
/** Problems with `value` against `schema`, as readable lines. Empty means valid. */
export declare function validate(schema: Schema, value: unknown, path?: string): string[];
/** The prompt that asks for the schema's shape and nothing else. */
export declare function buildPrompt(schema: Schema, instructions?: string, source?: "image" | "text"): string;
export interface Extracted {
    ok: boolean;
    value?: unknown;
    error?: string;
}
/**
 * Fixes the two slips small models make most when writing JSON, outside string values only (text inside a string is
 * never touched): a key left without a value (`"title":,` -> `"title":null`) and a trailing comma (`[1,2,]`).
 * Used only after a strict parse has failed, and the result is still validated against the schema, so a `null` that the
 * schema does not allow is reported as a problem rather than accepted.
 */
export declare function repairJson(text: string): string;
/**
 * Pulls one JSON value out of a model reply: the whole text, a fenced block, or the first balanced {...} / [...]
 * (a model that explains itself before or after the JSON still yields it). If none parses as it stands, the same
 * candidates are tried again after repairJson.
 */
export declare function extractJson(text: string): Extracted;
/** What the model is told when its reply failed, so the second attempt can fix the specific problem. */
export declare function correctionPrompt(problems: string[]): string;
