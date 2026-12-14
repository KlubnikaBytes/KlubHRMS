const LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const REDACT_KEYS = new Set([
  'password',
  'passwordhash',
  'jwt_secret',
  'jwtsecret',
  'device_api_secret',
  'deviceapisecret',
  'deviceauthtoken',
  'deviceauthtokenhash',
  'token',
  'secret',
  'authorization',
  'x-device-secret',
  'x-device-token',
]);

function redactSensitive(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item, depth + 1));

  const clean = {};
  for (const [key, val] of Object.entries(value)) {
    if (REDACT_KEYS.has(key.toLowerCase())) {
      clean[key] = '[REDACTED]';
    } else {
      clean[key] = redactSensitive(val, depth + 1);
    }
  }
  return clean;
}

function currentLevel() {
  const configured = (process.env.LOG_LEVEL || 'info').toLowerCase();
  return LEVELS[configured] ?? LEVELS.info;
}

function log(level, message, meta) {
  if (LEVELS[level] > currentLevel()) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level: level.toUpperCase(),
    message,
    ...(meta !== undefined ? { meta: redactSensitive(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export default {
  error: (msg, meta) => log('error', msg, meta),
  warn: (msg, meta) => log('warn', msg, meta),
  info: (msg, meta) => log('info', msg, meta),
  debug: (msg, meta) => log('debug', msg, meta),
};
