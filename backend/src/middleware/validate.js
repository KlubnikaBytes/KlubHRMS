import { ValidationError } from '../utils/errors.js';
import { sanitizeMongoPayload } from '../utils/sanitize.js';

export function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeMongoPayload(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeMongoPayload(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeMongoPayload(req.params);
  }
  next();
}

export function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const detailMsg = first
        ? `${first.path.length ? `${first.path.join('.')}: ` : ''}${first.message}`
        : 'Invalid request body';
      return next(
        new ValidationError(
          detailMsg,
          parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          }))
        )
      );
    }
    req.body = parsed.data;
    return next();
  };
}
