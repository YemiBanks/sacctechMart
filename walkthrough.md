# Security Summary

**Reviewed Files**: 31
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Profile Insert Role Escalation | `supabase/migrations/0006_security_hardening.sql` | 35 | The `BEFORE UPDATE` trigger blocked role elevation on profile updates, while direct profile `INSERT` under RLS lacked an insert trigger forcing default role values. | Critical | Fixed | Added `enforce_profile_insert_defaults()` (`BEFORE INSERT` trigger) so non-privileged callers always receive `role = 'customer'` and `is_active = true`. |
| Untrusted Host Header in Payment Callback | `server/app.ts` | 51 | `resolveAppOrigin()` accepted raw `x-forwarded-host` and `host` headers without strict validation when generating Paystack `callback_url`. | High | Fixed | Preferred validated `APP_URL` / `VERCEL_URL` and enforced strict protocol (`http`/`https`) and RFC hostname validation, rejecting injected hosts or characters. |
| Missing Rate Limiting & Memory Cap | `server/app.ts` | 94 | Public contact, checkout, payment, webhook, and admin routes had no request throttling, and fallback contact messages grew without bound. | High | Fixed | Added bounded per-IP sliding-window rate limiters returning `429 Retry-After` and capped the in-memory contact fallback list at 500 records. |
| Sandbox Endpoints Active During Paystack Mode | `server/app.ts` | 458 | `/api/payments/sandbox/session` and `/api/payments/sandbox/complete` remained callable even when Paystack was configured. | Medium | Fixed | Added a guard rejecting sandbox endpoints with `403` whenever Paystack or live mode is active. |
| Database Error & Route Echo Leakage | `server/app.ts` | 150 | HTTP `500` responses, Paystack webhook exceptions, and `/api` 404 responses could return raw internal database messages or echoed request paths. | Medium | Fixed | Logged internal errors server-side only, returned safe fallback messages on `500`s and webhooks, and stopped reflecting `req.originalUrl` in 404 JSON. |
| Missing Security Response Headers | `server/app.ts` | 141 | Express exposed `x-powered-by: Express` and lacked browser hardening headers and `Cache-Control: no-store` on sensitive endpoints. | Medium | Fixed | Disabled `x-powered-by`, enabled `trust proxy`, and added `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store`. |
| Unvalidated UUID Path & RPC Inputs | `server/admin/adminService.ts` | 75 | Admin CRUD paths and `create_secure_order` JSONB line-item parsing forwarded unvalidated ID strings directly to Postgres UUID/integer casts. | Medium | Fixed | Added `assertUuid()` checks across all admin endpoints and `fetchOrderInternal()`, plus regex pre-validation in `create_secure_order` and active-account checks for orders and reviews. |
| Mutable Search Path on SQL Utility Functions | `supabase/migrations/0006_security_hardening.sql` | 13 | `generate_order_number()` and `set_updated_at()` did not pin `SET search_path = public`. | Low | Fixed | Recreated both functions with `SET search_path = public`. |
| Unverified Image & Checkout Redirect URLs | `src/components/ui/SafeImage.tsx` | 13 | `SafeImage`, `ProfilePage`, and payment checkout redirects did not strictly enforce safe URL schemes and Paystack redirect domains. | Medium | Fixed | Added `isSafeImageSrc()` protocol allowlisting (`/` non-`//`, `http(s)`, raster base64), strict avatar URL validation, and `https://*.paystack.com` redirect allowlisting. |
| Missing Currency Fail-Closed Check | `server/payments/paystackProvider.ts` | 160 | Paystack verify and webhook parsing defaulted a missing `currency` field to `'USD'`, rather than rejecting empty currency values. | Low | Fixed | Removed the `'USD'` default fallback so missing currency fields fail closed during payment verification. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & API Keys | `src/lib/supabase.ts` | Browser bundle reads only public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; `SUPABASE_SERVICE_ROLE_KEY` and `PAYSTACK_SECRET_KEY` stay strictly on the server. |
| Order Pricing & Inventory | `supabase/migrations/0006_security_hardening.sql` | `create_secure_order` derives `user_id` from `auth.uid()`, locks product rows `FOR UPDATE`, reads authoritative DB price/stock, and computes delivery and totals server-side. |
| Payment Verification & Webhooks | `server/payments/verificationCore.ts` | Payments are marked `paid` only after server-side Paystack API verification or HMAC-SHA512 webhook validation matching order ID, reference, currency, and exact kobo amount. |
| Row-Level Data Isolation | `supabase/migrations/0001_initial_schema.sql` | RLS isolates `profiles`, `carts`, `cart_items`, `orders`, `order_items`, `payment_transactions`, `reviews`, and `contact_messages` to record owners and verified active admins. |
| Admin Authorization | `server/admin/adminService.ts` | Every `/api/admin/*` route verifies a valid Supabase JWT and checks `profiles.role === 'admin' && profiles.is_active !== false` in PostgreSQL before returning data. |
| Review Integrity | `supabase/migrations/0006_security_hardening.sql` | `validate_review_ownership()` enforces authenticated ownership, valid non-cancelled purchase history, comment bounds, and admin-only visibility moderation (`is_hidden`). |
| Dependency Security | `bun.lock` | `bun audit` checked all 269 resolved dependencies and reported zero known vulnerabilities. |

## PoC Verification

### Profile Self-Registration / Insert Role Escalation Attempt

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Role Guard on Profile Insert |
| Impact | Critical |
| Affected File | `supabase/migrations/0006_security_hardening.sql:35` |
| Test Scenario | Authenticated customer sends `POST /rest/v1/profiles` with `{ "id": "<auth.uid()>", "role": "admin", "is_active": true }`. |

#### How It Was Fixed
Added `enforce_profile_insert_defaults()` as a `BEFORE INSERT` trigger on `public.profiles` so any non-privileged database caller (`auth.role() <> 'service_role'`) always has `NEW.role := 'customer'` and `NEW.is_active := true` forced before the row is written.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Customer client calls PostgREST `INSERT` on `public.profiles` with `role: 'admin'`. | RLS `WITH CHECK (auth.uid() = id)` passes to trigger |
| 2 | `trg_profiles_enforce_insert_defaults` executes `enforce_profile_insert_defaults()` at `0006_security_hardening.sql:43`. | Caller identified as non-`service_role` |
| 3 | Trigger overwrites `NEW.role := 'customer'` and `NEW.is_active := true`. | **Handled Safely** — user cannot grant themselves admin privileges |

#### Conclusion
**Fix Verified** - Client-supplied `role` and `is_active` values are stripped and forced to least-privilege defaults on every non-privileged `INSERT`.

### Host Header Poisoning in Payment Callback & Sandbox Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted Host Header & Un-gated Sandbox Route |
| Impact | High |
| Affected File | `server/app.ts:51` |
| Test Scenario | Attacker sends `POST /api/payments/initialize` with `X-Forwarded-Host: evil.example.com\r\n`, or hits `POST /api/payments/sandbox/complete` while Paystack is active. |

#### How It Was Fixed
`resolveAppOrigin()` prefers validated `APP_URL` / `VERCEL_URL` and validates request hosts against strict RFC hostname rules (`VALID_HOST_REGEX`). Sandbox routes explicitly verify `getPaymentPublicConfig().provider === 'sandbox'` and non-live mode before processing.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `X-Forwarded-Host: evil.example.com\r\n` arrives at `POST /api/payments/initialize`. | Enters `resolveAppOrigin(req)` |
| 2 | `VALID_HOST_REGEX.test(rawHost)` at `server/app.ts:75` rejects whitespace/control chars; `APP_URL` / `VERCEL_URL` or `localhost:3000` is used instead. | Host header rejected |
| 3 | Request to `POST /api/payments/sandbox/complete` hits `server/app.ts:458` when Paystack is active. | **Handled Safely** — returns HTTP `403 SANDBOX_DISABLED` |

#### Conclusion
**Fix Verified** - Payment callback URLs cannot be poisoned by malformed forwarded hosts, and sandbox completion endpoints are unreachable while Paystack is active.

### Unauthenticated Admin Request, Malformed UUID & Internal Error Probe

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing ID Validation & Internal Error Leakage |
| Impact | Medium |
| Affected File | `server/admin/adminService.ts:75` |
| Test Scenario | Admin or caller sends `PATCH /api/admin/products/not-a-uuid` or triggers an unauthenticated call to `GET /api/admin/overview`. |

#### How It Was Fixed
`requireAdminCaller` verifies JWT + database `profiles.role === 'admin'` before any admin action; `assertUuid()` rejects malformed IDs with HTTP `400` before querying Postgres; `handleApiError()` logs HTTP `500` exceptions server-side and returns a generic fallback message.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `GET /api/admin/overview` arrives at `server/app.ts:506`. | Enters `adminLimiter` then `requireAdminCaller()` |
| 2 | `requireAdminCaller` rejects missing Bearer token at `server/admin/adminService.ts:159`. | Returns `401 UNAUTHORIZED` |
| 3 | Authenticated admin calling `updateAdminProduct('not-a-uuid', ...)` hits `assertUuid()` at `server/admin/adminService.ts:725`. | **Handled Safely** — returns `400 Product ID is invalid.` without SQL cast leakage |

#### Conclusion
**Fix Verified** - Admin endpoints fail closed on invalid sessions, reject malformed UUIDs cleanly, and never expose raw database internals.
