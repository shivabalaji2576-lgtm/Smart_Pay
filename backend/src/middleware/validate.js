const ApiError = require('../utils/ApiError');

/**
 * Module 3: Request Validation Middleware & Plain-JS Validators
 * Clean, dependency-free request validation helpers.
 */

function parseWithSchema(schema, input) {
  if (typeof schema === 'function') {
    return schema(input || {});
  }
  if (schema && typeof schema.safeParse === 'function') {
    return schema.safeParse(input || {});
  }
  throw new Error('Invalid validator schema supplied');
}

function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = parseWithSchema(schema, req[source]);
    if (!result.success) {
      const issues = result.error?.issues || [];
      return next(
        new ApiError(400, issues[0]?.message || 'Validation failed.', 'VALIDATION_ERROR', issues)
      );
    }
    if (source === 'body') {
      req.body = result.data;
    } else if (source === 'query') {
      req.validatedQuery = result.data;
    } else if (source === 'params') {
      req.validatedParams = result.data;
    }
    next();
  };
}

function fail(path, message) {
  return { success: false, error: { issues: [{ path, message }] } };
}

function ok(data) {
  return { success: true, data };
}

function checkString(value, { label = 'Field', required = true, min = 0, max = 1000, trim = true, lowercase = false, uppercase = false, pattern = null, patternMessage = '', allowEmpty = false, defaultValue } = {}) {
  if (value === undefined || value === null) {
    if (defaultValue !== undefined) return { value: defaultValue };
    if (!required) return { value: undefined };
    return { error: `${label} is required` };
  }
  if (typeof value !== 'string') {
    return { error: `${label} must be text` };
  }
  let s = trim ? value.trim() : value;
  if (lowercase) s = s.toLowerCase();
  if (uppercase) s = s.toUpperCase();
  if (allowEmpty && s === '') return { value: '' };
  if (min > 0 && s.length < min) return { error: patternMessage || `${label} must be at least ${min} characters` };
  if (s.length > max) return { error: `${label} must be at most ${max} characters` };
  if (pattern && !pattern.test(s)) return { error: patternMessage || `Invalid ${label}` };
  return { value: s };
}

function checkNumber(value, { label = 'Amount', required = true, min = -Infinity, max = Infinity, integer = false, positive = false, defaultValue } = {}) {
  if (value === undefined || value === null || value === '') {
    if (defaultValue !== undefined) return { value: defaultValue };
    if (!required) return { value: undefined };
    return { error: `${label} is required` };
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return { error: `${label} must be a valid number` };
  if (integer && !Number.isInteger(num)) return { error: `${label} must be a whole integer` };
  if (positive && num <= 0) return { error: `${label} must be greater than zero` };
  if (num < min) return { error: `${label} must be at least ${min}` };
  if (num > max) return { error: `${label} must be at most ${max}` };
  return { value: num };
}

function checkEnum(value, allowed, { label = 'Option', required = true, defaultValue } = {}) {
  if (value === undefined || value === null) {
    if (defaultValue !== undefined) return { value: defaultValue };
    if (!required) return { value: undefined };
    return { error: `${label} is required` };
  }
  if (!allowed.includes(value)) {
    return { error: `Invalid ${label}. Allowed: ${allowed.join(', ')}` };
  }
  return { value };
}

function checkBoolean(value, { label = 'Flag', defaultValue } = {}) {
  if (value === undefined || value === null) {
    return { value: defaultValue };
  }
  if (typeof value !== 'boolean') {
    return { error: `${label} must be true or false` };
  }
  return { value };
}

function createSchema(validatorFn) {
  return {
    safeParse(input) {
      return validatorFn(input && typeof input === 'object' ? input : {});
    },
  };
}

module.exports = {
  validate,
  fail,
  ok,
  checkString,
  checkNumber,
  checkEnum,
  checkBoolean,
  createSchema,
};
