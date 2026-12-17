# 0005 Arbiter console on its own host

**Status:** accepted.

**Context.** Arbiters decide who receives escrowed money. Their console should not share an origin with the trader app: a cross-site scripting bug in a trader page must not be able to read an arbiter's session or act as one.

**Decision.**

- Set `ARBITER_HOST` (for example `arbiter.sorobanpool.example`) to serve the console from its own host. `proxy.ts` (`routeByHost`) then:
  - rewrites `/` on that host to `/arbiter`,
  - serves `/arbiter/*` and the sign-in, offline, privacy, terms and help pages there,
  - redirects every other path on that host (trader, supplier, admin) to its root,
  - redirects `/arbiter/*` on the main host to the arbiter host.
- Browser storage is per origin, so a session on the arbiter host is separate from one on the main host. Arbiters sign in on their own host.
- Role checks stay in place on both sides: the `/arbiter` layout shows the console only to the `ARBITER` role (`useRoleGuard`), and the API enforces the same role on `/arbiter/*`. An idle arbiter session ends like an admin one.
- With `ARBITER_HOST` unset (local development, preview deploys) the console stays on the main host.

**Consequences.**

- Deploy both hostnames to the same app and set `ARBITER_HOST` to the exact host, including the port if it is not 443. Redirects use `https`.
- The API must allow the arbiter origin in CORS.
