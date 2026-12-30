"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.buildPrompt = buildPrompt;
exports.correctionPrompt = correctionPrompt;
exports.extractJson = extractJson;
exports.repairJson = repairJson;
exports.validate = validate;
// Structured output for useVision. A small JSON-Schema subset (enough to describe a form or a report), validated
// here instead of pulling in a validator: the prompt asks the model for JSON, and small on-device models often
// answer with prose, code fences or a wrong field, so the reply must be parsed and checked before the app sees it.

const typeOf = value => value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "object" ? "object" : typeof value;
function matchesType(value, type) {
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  return typeOf(value) === type;
}

/** Structural equality for JSON values: an enum may list objects and arrays, and parsed ones are new references, so `===` never matches. */
function sameJson(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  const x = a;
  const y = b;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every(k => k in y && sameJson(x[k], y[k]));
}

/** Problems with `value` against `schema`, as readable lines. Empty means valid. */
function validate(schema, value, path = "$") {
  const problems = [];
  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  const allowed = schema.nullable ? [...types, "null"] : types;
  if (allowed.length && !allowed.some(t => matchesType(value, t))) {
    problems.push(`${path} should be ${allowed.join(" or ")}, got ${typeOf(value)}`);
    return problems;
  }
  if (schema.enum && !schema.enum.some(e => sameJson(e, value))) {
    problems.push(`${path} should be one of ${schema.enum.map(e => JSON.stringify(e)).join(", ")}, got ${JSON.stringify(value)}`);
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const record = value;
    for (const key of schema.required ?? []) {
      if (!(key in record)) problems.push(`${path}.${key} is missing`);
    }
    for (const [key, child] of Object.entries(schema.properties ?? {})) {
      if (key in record) problems.push(...validate(child, record[key], `${path}.${key}`));
    }
  }
  if (Array.isArray(value) && schema.items) {
    value.forEach((item, i) => problems.push(...validate(schema.items, item, `${path}[${i}]`)));
  }
  return problems;
}

/** The prompt that asks for the schema's shape and nothing else. */
function buildPrompt(schema, instructions, source = "image") {
  const thing = source === "text" ? "text" : "image";
  return [instructions?.trim() || `Read the ${thing} and extract the requested information.`, "Reply with ONLY a JSON value that matches this JSON Schema. No prose, no explanation, no code fences.", `If a value is not ${source === "text" ? "present in the text" : "visible in the image"}, use null for it when the schema allows that; never invent one.`, JSON.stringify(schema)].join("\n\n");
}

// One shape rather than a union: the package builds without `strict`, where a boolean tag does not narrow.

/**
 * Fixes the two slips small models make most when writing JSON, outside string values only (text inside a string is
 * never touched): a key left without a value (`"title":,` -> `"title":null`) and a trailing comma (`[1,2,]`).
 * Used only after a strict parse has failed, and the result is still validated against the schema, so a `null` that the
 * schema does not allow is reported as a problem rather than accepted.
 */
function repairJson(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") out += text[++i] ?? "";else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    const next = () => {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      return text[j];
    };
    if (ch === ":" && (next() === "," || next() === "}" || next() === "]")) out += ":null";else if (ch === "," && (next() === "}" || next() === "]")) continue;else out += ch;
  }
  return out;
}

/**
 * Pulls one JSON value out of a model reply: the whole text, a fenced block, or the first balanced {...} / [...]
 * (a model that explains itself before or after the JSON still yields it). If none parses as it stands, the same
 * candidates are tried again after repairJson.
 */
function extractJson(text) {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return {
    ok: false,
    error: "the reply was empty"
  };
  const candidates = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) candidates.push(fenced[1].trim());
  const balanced = firstBalanced(trimmed);
  if (balanced) candidates.push(balanced);
  // No object or array in the reply: a scalar schema (a number, a yes/no, a quoted string) is answered with a bare value inside prose
  // ("The answer is 42"), which would otherwise never be found.
  // Only when the reply has no braces or brackets at all: a truncated or malformed object must stay an error, not become its first string.
  else if (!/[{[\]}]/.test(trimmed)) {
    const scalar = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/.exec(trimmed);
    if (scalar) candidates.push(scalar[0]);
  }
  for (const candidate of candidates) {
    try {
      return {
        ok: true,
        value: JSON.parse(candidate)
      };
    } catch {
      // try the next candidate
    }
  }
  for (const candidate of candidates) {
    try {
      return {
        ok: true,
        value: JSON.parse(repairJson(candidate))
      };
    } catch {
      // nothing usable in this one either
    }
  }
  // A reply that opens a JSON value and never closes it ran out of room (the model's output limit), which needs a different
  // fix from a typo: say so, so neither the developer nor the retry is told to "fill in a blank field".
  if (trimmed.search(/[{[]/) !== -1 && !firstBalanced(trimmed)) {
    return {
      ok: false,
      error: "the reply was cut off before the JSON was complete (it hit the output limit): raise genConfig.maxTokens, and keep text fields short"
    };
  }
  return {
    ok: false,
    error: "the reply was not valid JSON (every field needs a value: use null or an empty string, never leave one blank)"
  };
}
function firstBalanced(text) {
  const start = text.search(/[{[]/);
  if (start === -1) return null;
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;else if (ch === open) depth++;else if (ch === close && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/** What the model is told when its reply failed, so the second attempt can fix the specific problem. */
function correctionPrompt(problems) {
  return `That reply was not usable: ${problems.slice(0, 6).join("; ")}. Reply again with ONLY the JSON value, nothing else.`;
}