/* Salt + hash of the original shared owner login. The password itself is not stored anywhere.
 * Used to (a) create the first Owner account and (b) detect — by hashing what the user actually
 * typed — whether an account is still using the shared password. */
import { hashPassword, safeEqual } from './hash.js';

export const OWNER_BOOTSTRAP = {
  username: 'prabhupada108',
  salt: 'kheral-impourium::auth::v1',
  hash: 'c9180b2b5ac7dd0158c4df551e7a9156fb75fb7fd0c72241e099b3e1844a96f7'
};

/* True only if this exact username + password is the original shared login. */
export function isDefaultCredential(username, password) {
  if (String(username).toLowerCase() !== OWNER_BOOTSTRAP.username) return false;
  return safeEqual(hashPassword(OWNER_BOOTSTRAP.salt, OWNER_BOOTSTRAP.username, password), OWNER_BOOTSTRAP.hash);
}

/* Password rules shared by the UI and the data layer. Returns an error message or ''. */
export function passwordProblem(pw, username) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 128) return 'Password is too long (max 128 characters).';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Password must contain at least one letter and one number.';
  if (username && pw.toLowerCase().includes(String(username).toLowerCase())) return 'Password must not contain the User ID.';
  return '';
}
