import { AuthError } from '../utils/authError.js';

const invalid = (message) => {
  throw new AuthError(400, message, 'VALIDATION_ERROR');
};

function bodyObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    invalid('Request body must be a JSON object.');
  }
  return body;
}
function textField(value, name, min, max) {
  if (typeof value !== 'string') invalid(name + ' is required.');
  const result = value.trim();
  if (result.length < min || result.length > max) {
    invalid(name + ' must have ' + min + '–' + max + ' characters.');
  }
  return result;
}
export function emailField(value) {
  const email = textField(value, 'Email', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid('Enter a valid email address.');
  return email;
}
function passwordField(value, isRegistration) {
  // Do not trim or alter password characters.
  if (
    typeof value !== 'string' ||
    value.length < (isRegistration ? 12 : 1) ||
    value.length > 128 ||
    Buffer.byteLength(value, 'utf8') > 512
  ) {
    invalid(isRegistration ? 'Password must be 12–128 characters.' : 'Enter your password.');
  }
  return value;
}

export function validateNewPassword(password) {
  return passwordField(password, true);
}

export function validateRegister(raw) {
  const body = bodyObject(raw);
  return {
    name: textField(body.name, 'Name', 2, 150),
    email: emailField(body.email),
    password: validateNewPassword(body.password),
    organizationName: textField(body.organizationName, 'Organization name', 2, 150),
  };
}

export function validateLogin(raw) {
  const body = bodyObject(raw);
  const credentials = {
    email: emailField(body.email),
    password: passwordField(body.password, false),
  };
  if (body.organizationSlug !== undefined) {
    credentials.organizationSlug = textField(
      body.organizationSlug,
      'Organization slug',
      1,
      100,
    ).toLowerCase();
    if (!/^[a-z0-9-]+$/.test(credentials.organizationSlug)) invalid('Invalid organization slug.');
  }
  return credentials;
}
