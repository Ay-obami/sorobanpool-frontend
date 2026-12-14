/**
 * Thrown when the device refuses to sign. It lives apart from the verifier so that screens which only
 * explain errors do not load the Stellar SDK.
 */
export class UnsafeTransaction extends Error {
  constructor(public readonly reason: string) {
    super(`UNSAFE_TRANSACTION: ${reason}`);
  }
}
