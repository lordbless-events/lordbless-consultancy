# Digital Products local-to-production handoff

The commerce foundation and both incremental migrations are prepared locally. No migration or Edge Function in this handoff has been applied or deployed from the local workspace. Paystack remains test-only; no live checkout or delivery is enabled by this handoff.

## Required server-side configuration

Configure secrets only in the Supabase Edge Function secrets store. Never put secret values in browser code, SQL files, Git, screenshots or shell history.

| Variable | Required by | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | All commerce functions | Supabase project URL. |
| `SUPABASE_ANON_KEY` | Quotation email, delivery email and receipt resend functions | Public project key used with the caller's authenticated session. |
| `SUPABASE_SERVICE_ROLE_KEY` | Trusted commerce functions | Server-side database and private Storage access. |
| `PAYSTACK_SECRET_KEY` | Order/quotation checkout and webhook | Use a Paystack **test** secret only. The checkout functions reject live keys. |
| `PAYSTACK_ENVIRONMENT` | Checkout initializer | Must be `test`; live is intentionally disabled. |
| `PORTAL_ALLOWED_ORIGINS` | Public Digital Products functions | Comma-separated exact additional origins; production and localhost:5500 are already allowed in source. |
| `DIGITAL_RATE_LIMIT_SALT` | Checkout, request, acceptance and recovery rate limits | Stable server-only salt. |
| `DIGITAL_RECOVERY_CODE_SALT` | Purchase recovery endpoints | Random server-only secret used to hash emailed one-time codes and rate-limit recovery. |
| `DIGITAL_STORE_RETURN_URL` | Checkout initializers | Optional approved return URL whose origin must be allowlisted. |
| `RESEND_API_KEY` | Quote email, purchase confirmation, recovery and delivery email | Existing Resend server credential. |
| `LORDBLESS_EMAIL_FROM` | Quote email, purchase confirmation, recovery and delivery email | Verified sender identity. |

Recovery requires `RESEND_API_KEY`, `LORDBLESS_EMAIL_FROM` and `DIGITAL_RECOVERY_CODE_SALT`. Codes expire after 15 minutes and are one-use; download links expire after five minutes. Quotation acceptance links expire after 14 days unless the quote's own validity ends earlier. Missing email configuration disables those sends with a clear error; it does not simulate success.

## Controlled application and deployment order

1. Verify the intended Supabase project reference. Read-only inspect the installed Finance accounting and identity/access prerequisites (`202612020001` through `202612020005`, as required by the foundation), the Digital Products foundation, permissions, private buckets, and Finance RPC/table definitions. Do not infer production state from local files.
2. Confirm `202612060001_digital_products_commerce_foundation.sql` is installed and compatible. Do not rerun it if already installed.
3. Review and approve, then apply `202612070001_digital_products_recovery_and_version_safety.sql`.
4. Review and approve, then apply `202612070002_digital_products_quotation_workflow.sql`. Its preflight requires the safeguards from step 3.
5. Set the Digital Products gateway to test. No Finance clearing account is required for test transactions because the foundation posts Finance records only for verified live payments. Configure the Paystack **test** webhook endpoint for `paystack-digital-webhook`.
6. Deploy these functions only after the required migrations and secrets are in place. Replace `<verified-project-ref>` with the project reference independently confirmed in the Supabase dashboard/CLI. Do not use this sample as authorization to deploy.

```powershell
npx.cmd supabase functions deploy get-digital-storefront --project-ref <verified-project-ref>
npx.cmd supabase functions deploy submit-digital-product-request --project-ref <verified-project-ref>
npx.cmd supabase functions deploy initialize-digital-order --project-ref <verified-project-ref>
npx.cmd supabase functions deploy verify-digital-order --project-ref <verified-project-ref>
npx.cmd supabase functions deploy request-digital-order-recovery --project-ref <verified-project-ref>
npx.cmd supabase functions deploy paystack-digital-webhook --project-ref <verified-project-ref>
npx.cmd supabase functions deploy send-digital-product-quotation --project-ref <verified-project-ref>
npx.cmd supabase functions deploy accept-digital-product-quotation --project-ref <verified-project-ref>
npx.cmd supabase functions deploy initialize-digital-quotation --project-ref <verified-project-ref>
npx.cmd supabase functions deploy send-digital-product-delivery --project-ref <verified-project-ref>
npx.cmd supabase functions deploy resend-digital-order-confirmation --project-ref <verified-project-ref>
```

These commands are activation instructions only; they were not run during local work. No live Paystack key, webhook, checkout, credential, email or migration was configured or activated here.

## Controlled test procedure

- A manager creates clearly named dummy products, marks them as test products, and uploads only harmless test files into the private product bucket. Test products may be published for staff setup but are excluded from public catalogue policies and storefront responses.
- Staff test checkout is available only in the Admin product list for a published designated test product. It requires `digital_products.manage`, a test gateway setting, and a Paystack test secret. The public checkout endpoint rejects test mode and every test product.
- For personalized-flow testing, create a published designated personalized test product with `is_personalisable`, GHS price and a harmless protected test file. Admin creates an internal test request, prepares and sends a quote, accepts through its one-time email link, then initializes test payment. Each request can have only one quotation order; concurrent alternative quote acceptance and payment initialization are serialized and duplicate orders are rejected.
- After test payment verification, staff may move the request through preparation and deliver only a private file uploaded under that request folder. The database rejects website/software links for test requests. Recovery can issue a time-limited link for that designated test file and receipt; it cannot expose a commercial product from a test transaction.
- Test receipts and orders remain marked TEST. Test orders do not create Finance account transactions, live public catalogue counts, or access to non-test products.

## Minimum post-activation checks

- Use only an approved Paystack test transaction; verify test receipts remain labelled TEST, create no Finance transactions, grant no commercial-product entitlement, and recover only the designated harmless test file.
- Confirm duplicate provider references cannot create a second Finance record or receipt.
- Confirm paid quote requests move to Paid only after webhook verification; unpaid requests cannot be moved into production or delivered.
- Confirm quote, receipt, recovery and delivery emails fail visibly when Resend is unavailable.
- Verify delivery status/history and the recovered download link without claiming that a link being issued proves a download completed.
- Keep live checkout disabled until separately approved.