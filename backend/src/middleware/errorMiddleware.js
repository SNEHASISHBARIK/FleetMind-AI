import logger from '../config/logger.js';

export const notFound = (req, res, next) => {
  const error = new Error('API route not found');
  error.statusCode = 404;
  next(error);
};

export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const code = err.statusCode || err.status;

  const statusCode = Number.isInteger(code) && code >= 400 && code <= 599 ? code : 500;

  logger.error(err.message);

  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 ? 'Internal server error' : err.message,
  });
};
