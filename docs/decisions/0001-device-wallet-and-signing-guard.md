# 0001 Device wallet, and the device verifies what it signs

> **Wallet part superseded (November 2026)** by contracts ADR 0006: the default wallet is a passkey smart wallet (`lib/passkey-signer.ts`); nothing secret is stored in the browser and there is no backup to write down. The device key below remains only as a testnet fallback for browsers without passkeys. **The signing guard (`lib/verify.ts`) still applies to every wallet kind.**

**Context.** The wallet decision (passkey smart wallet vs MPC) is open. The backend builds transactions; the user signs only Soroban authorization entries.

**Decision.** Interim: an ed25519 key generated on the device (IndexedDB), gated by a WebAuthn "fingerprint/face" prompt where available. Because the backend builds what is signed, `lib/verify.ts` inspects the *whole* authorization tree first: the root call must be exactly the contract and function the user asked for, and the only nested calls allowed are USDC `transfer`s from the user into SorobanPool contracts (optionally capped at the amount the screen showed). A compromised backend therefore cannot redirect funds. The app refuses to sign if `NEXT_PUBLIC_DEPLOYMENTS` is missing (fail closed).

**Consequences.** The WebAuthn gate is a local confirmation, not a key derivation: malware with page access could read the stored key. This must be replaced by the smart-wallet decision before mainnet. The backup secret is shown to the user and must be kept safe.

---

## Signing guard threat model

### Why the guard exists

SorobanPool follows a **backend-builds / device-signs** architecture: the
server assembles the Soroban transaction (including every authorization entry)
and the browser signs it. This is convenient but shifts trust: a compromised
or malicious server could embed a hidden token transfer, an extra contract
call, or an inflated amount in the authorization tree. The user's WebAuthn
prompt would still appear and the payment would still seem normal.

`lib/verify.ts` (`assertSafeAuth`) is the last line of defense before the
key is used. It runs entirely on the device, in the browser, before any
signature is produced. If it throws `UnsafeTransaction` the wallet refuses to
sign and the error propagates to the calling screen.

---

### Threats and mitigations

| # | Threat | How the guard mitigates it |
|---|---|---|
| T1 | Backend embeds an extra call to drain the user's wallet | Root invocation must match **exactly** the contract and function name the UI requested. Any deviation throws. |
| T2 | Backend adds a nested USDC transfer to its own address | Nested `transfer` calls are allowed **only** if the recipient is one of the three known SorobanPool contracts (`group_buy`, `disputes`, `supplier_bond`). Any other recipient throws. |
| T3 | Backend inflates the transfer amount beyond what was shown to the user | When the calling screen supplies `maxTransfer`, the guard accumulates every nested transfer and throws if the total exceeds that cap. |
| T4 | Backend redirects the transfer source to a third party | The `from` argument of every nested USDC transfer is checked against `rules.user`. A different sender throws. |
| T5 | Backend includes a non-contract (e.g. classic) authorization | Only `sorobanAuthorizedFunctionTypeContractFn` entries are accepted. Any other function type throws immediately. |
| T6 | Backend sends a transaction with nothing that requires the user's approval | If no entry in the authorization list belongs to `rules.user`, the guard throws — the request is treated as suspicious rather than a no-op. |
| T7 | Missing deployment config (misconfigured environment) | `assertSafeAuth` requires a fully-populated `Deployment` object. If the logical contract name cannot be resolved, the call is refused. The app-level config (`lib/config.ts`) refuses to boot without `NEXT_PUBLIC_DEPLOYMENTS`, so the guard never receives an empty deployment map in production. |

---

### What is checked

For each base64-encoded `SorobanAuthorizationEntry` passed to `assertSafeAuth`:

1. **Credential type** — only `sorobanCredentialsAddress` and
   `sorobanCredentialsAddressV2` are accepted; anything else (e.g. a classic
   source-account credential) is refused immediately.

2. **Ownership filter** — entries not signed by `rules.user` are skipped
   entirely; the guard only validates what the device will actually sign.

3. **Root invocation** (depth 0) — the contract address must equal the
   resolved address of `rules.contract` and the function name must equal
   `rules.fn`. Both must match exactly; wildcards are not accepted.

4. **Nested invocations** (depth ≥ 1) — the only permitted call is
   `usdc.transfer(from, to, amount)` where:
   - `from` is `rules.user`
   - `to` is one of the three SorobanPool escrow/bond/dispute contracts
   - `amount` contributes toward the optional `maxTransfer` cap

5. **Sub-invocations** — the check recurses into every `subInvocations`
   array, so a nested call cannot smuggle a second-level unauthorized
   invocation past the top-level filter.

6. **Transfer cap** — if `rules.maxTransfer` is set, the cumulative `sent`
   across all nested transfers is compared after the walk. Exceeding it
   throws even if each individual transfer was otherwise allowed.

---

### Limitations

The following are **not** guaranteed by the guard and must be addressed by
other controls or in future iterations:

| Limitation | Notes |
|---|---|
| **No ledger-sequence check** | The guard does not verify that the transaction expires soon. A signed envelope could theoretically be replayed later if the sequence number is reused (mitigated by Stellar's account sequence but not enforced here). |
| **Relies on correct `rules` input** | The guard is only as strong as the `AuthRules` object the calling screen constructs. If a screen passes the wrong `contract` / `fn` / `maxTransfer`, the guard enforces the wrong invariant. Screen authors must pull these values from the same source of truth as the UI copy. |
| **Deployment address freshness** | The guard uses the deployment map from `NEXT_PUBLIC_DEPLOYMENTS`. If a contract is upgraded to a new address and the env var is not updated, the old address check will reject legitimate transactions signed against the new contract. |
| **Device key accessible to same-origin scripts** | For the testnet ed25519 fallback, the key lives in IndexedDB and could be read by an XSS payload with same-origin access. The passkey smart-wallet path eliminates this: the credential never leaves secure hardware. |
| **USDC contract assumed non-upgradeable** | The guard hard-codes `deployment.usdc` as the only allowed token for nested transfers. A future multi-token flow would need an expanded allowlist. |

---

### Key source files

| File | Role |
|---|---|
| `lib/verify.ts` | `assertSafeAuth` — the guard implementation |
| `lib/unsafe-transaction.ts` | `UnsafeTransaction` error class thrown on refusal |
| `lib/passkey-signer.ts` | Primary wallet; calls `assertSafeAuth` before signing |
| `lib/wallet.ts` | Testnet ed25519 fallback; also calls `assertSafeAuth` |
| `lib/config.ts` | Loads and validates `NEXT_PUBLIC_DEPLOYMENTS` at startup |
| `lib/verify.test.ts` | Unit tests for the guard |
