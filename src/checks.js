// Checks on what people type, and the error that carries a clear message back to them.

export class ActionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function cleanText(value, max, label) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max)
    throw new ActionError(400, `${label} must be between 1 and ${max} characters.`);
  return text;
}

export function cleanCount(value, label) {
  const count = value === "" ? NaN : Number(value);
  if (!Number.isInteger(count) || count < 0 || count > 9999)
    throw new ActionError(400, `${label} must be a whole number from 0 to 9,999.`);
  return count;
}
