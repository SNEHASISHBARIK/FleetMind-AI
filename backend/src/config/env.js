import dotenv from 'dotenv';

dotenv.config();

const port = Number(process.env.PORT || 5000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Invalid PORT');
}

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: port,
  HOST: process.env.HOST || '127.0.0.1',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
};
