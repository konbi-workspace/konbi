/**
 * What went wrong, as a code the screens translate. Messages never hold a secret.
 *   format       a value isn't in a form this plugin reads
 *   unsupported  a newer or older format, refused rather than guessed
 *   integrity    the authentication code doesn't match: wrong key, or tampered data
 *   weak-kdf     the server asks for derivation settings below the minimum
 *   argon2       the account uses Argon2id and no implementation was given
 *   second-step  the server asks for the authenticator's code
 *   second-wrong that code isn't right
 */
export class VaultError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}
