export class AuthError extends Error {
  constructor(status, message, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

export function authReply(res, status, message, data) {
  return res.status(status).json({
    success: true,
    message,
    ...(data === undefined ? {} : { data }),
  });
}

export function authFail(res, status, message, code) {
  return res.status(status).json({ success: false, message, code });
}

// Keep database internals, token values and stack traces out of responses.
export function authHandler(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      if (res.headersSent) return next(error);
      if (error instanceof AuthError) {
        return authFail(res, error.status, error.message, error.code);
      }
      console.error('FleetMind authentication failed:', error?.code || error?.name || 'Error');
      return authFail(res, 500, 'Authentication service unavailable.', 'INTERNAL_ERROR');
    }
  };
}
