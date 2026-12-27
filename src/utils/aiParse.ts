function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Coerces clean numeric rupee strings such as `"250"` or `"₹1,250.50"` into
 * finite JS numbers while leaving empty or invalid values untouched for Zod.
 */
export function normalizeRupeeNumber(value: unknown): unknown {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[₹,\s]/g, '').trim();
    if (!cleaned) {
      return value;
    }
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return value;
}

/**
 * Extracts a JSON object `{...}` or array `[...]` from raw LLM output,
 * stripping optional markdown code fences and surrounding prose.
 */
export function extractJsonPayload(content: string): string {
  let text = content.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  }
  if (
    (text.startsWith('{') && text.endsWith('}')) ||
    (text.startsWith('[') && text.endsWith(']'))
  ) {
    return text;
  }
  const objStart = text.indexOf('{');
  const objEnd = text.lastIndexOf('}');
  const arrStart = text.indexOf('[');
  const arrEnd = text.lastIndexOf(']');

  if (
    arrStart >= 0 &&
    arrEnd > arrStart &&
    (objStart === -1 || arrStart < objStart)
  ) {
    return text.slice(arrStart, arrEnd + 1);
  }
  if (objStart >= 0 && objEnd > objStart) {
    return text.slice(objStart, objEnd + 1);
  }
  return text;
}

/**
 * Extracts a JSON object `{...}` from raw LLM output, stripping optional
 * markdown code fences and surrounding prose.
 */
export function extractJsonObject(content: string): string {
  let text = content.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    text = fenced[1].trim();
  }
  if (text.startsWith('{') && text.endsWith('}')) {
    return text;
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return text.slice(start, end + 1);
  }
  return text;
}

/**
 * Normalizes Quick Add responses that return a raw array or a single entry
 * object into `{ items: [...] }` before Zod validation.
 */
export function normalizeQuickEntryEnvelope(parsed: unknown): unknown {
  if (Array.isArray(parsed)) {
    return { items: parsed };
  }
  if (
    isPlainObject(parsed) &&
    !('items' in parsed) &&
    ('amountRupees' in parsed || 'type' in parsed)
  ) {
    return { items: [parsed] };
  }
  return parsed;
}
