# Crossword Clash Plus: what Andrew sets up by hand

Everything the code reads from an environment variable or a Supabase secret,
and every dashboard step that only the account owner can do. The code never
holds a key. Decisions behind each step are in `docs/monetization-spec.md`
(the ten decisions at its top were all accepted on 2026-10-23).

Sections are in the order the PRs land. Do the "Entitlements foundation"
section once PR 1 merges; the rest follow their PRs.

---

## 1. Entitlements foundation (PR 1)

### 1.1 Database

Apply the migration (it creates `entitlements`, `purchase_events`,
`feature_usage`, `has_entitlement()`, `consume_allowance()` and redefines
`retention_sweep()` so a paying anonymous user is never swept):

```bash
npx supabase db push --dry-run --linked </dev/null
```

```bash
npx supabase db push --linked </dev/null
```

Nothing runs at apply time. To give an account Plus by hand (press, your own
accounts), insert a `grant` row in the SQL editor; the app treats it exactly
like a purchase and it never expires:

```sql
insert into entitlements (user_id, product, source, status, expires_at)
values ('<auth.users id>', 'plus', 'grant', 'active', null);
```

### 1.2 Edge functions and their secrets

`verify-purchase` receives webhooks that carry no Supabase JWT, so it must be
deployed with the gateway's JWT check off (it checks the user itself on its
`/reconcile` route):

```bash
npx supabase functions deploy verify-purchase --no-verify-jwt --project-ref rdqdhawlxuclfxpsvdgs </dev/null
```

`delete-account` now cancels billing before deleting the user and needs the
vendor keys too:

```bash
npx supabase functions deploy delete-account --project-ref rdqdhawlxuclfxpsvdgs </dev/null
```

Secrets (set the ones you have; a route whose secret is missing answers 503
and does nothing):

```bash
npx supabase secrets set REVENUECAT_WEBHOOK_SECRET=<random string you choose> REVENUECAT_SECRET_KEY=<RevenueCat secret API key> STRIPE_SECRET_KEY=<sk_live_…> STRIPE_WEBHOOK_SECRET=<whsec_…> --project-ref rdqdhawlxuclfxpsvdgs </dev/null
```

| Secret | Where it comes from | Used by |
|---|---|---|
| `REVENUECAT_WEBHOOK_SECRET` | You invent it (a long random string) and paste the same value into RevenueCat's webhook "Authorization header value" field (§1.4). The function compares the whole `Authorization` header to it. | `verify-purchase/revenuecat` |
| `REVENUECAT_SECRET_KEY` | RevenueCat → Project → API keys → **Secret** key (`sk_…`). Never the public SDK key. | `verify-purchase/reconcile` (Restore purchases), `delete-account` |
| `STRIPE_SECRET_KEY` | Stripe Dashboard → Developers → API keys → Secret key. Use the **test** key until launch day, then rotate to live. | `verify-purchase` (fetching a subscription after checkout, reconcile), `delete-account`, `create-checkout` and `billing-portal` (PR 3) |
| `STRIPE_WEBHOOK_SECRET` | Shown once when the webhook endpoint is created (§1.3), `whsec_…`. Test and live endpoints have different secrets. | `verify-purchase/stripe` |
| `REVENUECAT_ALLOW_SANDBOX` | Optional. Set to `1` only on a staging Supabase project; in production, sandbox purchases are ignored so a tester never gets live Plus. | `verify-purchase/revenuecat` |

### 1.3 Stripe webhook endpoint

`pnpm stripe:setup` (§3.1 step 2) creates the endpoint together with the
product and prices, and prints its signing secret once, as the
`STRIPE_WEBHOOK_SECRET` line for `.env.local` and the `secrets set` command.
What it makes, for the record (or to add by hand under Developers →
Webhooks → **Add endpoint**):

- Endpoint URL: `https://rdqdhawlxuclfxpsvdgs.supabase.co/functions/v1/verify-purchase/stripe`
- Events to send: `checkout.session.completed`,
  `customer.subscription.created`, `customer.subscription.updated`,
  `customer.subscription.deleted`. (Invoice events are not needed: Stripe
  moves the subscription to `past_due` and back itself and sends
  `customer.subscription.updated` each time.)
- API version pinned to `2026-06-24.dahlia`, the payload shape
  `purchaseEvents.ts` was written against.
- A rerun updates the events and description but cannot show the secret
  again; to rotate it, delete the endpoint in the dashboard and rerun.

Refunds: cancel the subscription in the dashboard as well as refunding the
charge; the cancellation is what reaches the app (`…deleted` → `expired`).

To test locally with the Stripe CLI:

```bash
stripe listen --forward-to https://rdqdhawlxuclfxpsvdgs.supabase.co/functions/v1/verify-purchase/stripe
```

(it prints a temporary `whsec_…`; set that as the secret on the project while
testing, then put the dashboard endpoint's secret back).

### 1.4 RevenueCat webhook (apps; needed from PR 3)

RevenueCat → Project → Integrations → **Webhooks** → Add:

- Webhook URL: `https://rdqdhawlxuclfxpsvdgs.supabase.co/functions/v1/verify-purchase/revenuecat`
- Authorization header value: the exact string you set as
  `REVENUECAT_WEBHOOK_SECRET` (RevenueCat sends it verbatim as the
  `Authorization` header).
- Environment: Production (sandbox events are ignored by the function unless
  `REVENUECAT_ALLOW_SANDBOX=1`).

The function reads these event types: `INITIAL_PURCHASE`, `RENEWAL`,
`UNCANCELLATION`, `PRODUCT_CHANGE`, `SUBSCRIPTION_EXTENDED`,
`NON_RENEWING_PURCHASE`, `CANCELLATION` (incl. `CUSTOMER_SUPPORT` →
revoked), `SUBSCRIPTION_PAUSED`, `BILLING_ISSUE`, `EXPIRATION`, `TRANSFER`.
The entitlement identifier in RevenueCat **must be `plus`** (that is the
string the function looks for in `entitlement_ids`).

### 1.5 Checking it works

- Send a test event from the Stripe dashboard (webhook → Send test event):
  the function answers 200 with `{"ok":true,"action":"ignore",…}` because a
  test event has no `metadata.uid`; a row appears in `purchase_events`.
- RevenueCat → webhook → **Send test event**: answers 200 with
  `{"ok":true,"action":"ignore","reason":"test_event"}`.
- A real purchase shows up as a row in `entitlements` with `status =
  'active'` and an `expires_at`; the app shows Plus within a tab switch.

### 1.6 Turning Plus on in the clients

Nothing in the UI changes until the build has `VITE_PLUS=1` (Vercel →
Project → Settings → Environment Variables, Production; and the mobile build
env). Leave it unset until the Stripe account (PR 3) is live.

---

## 2. Gates (PR 2)

No new accounts. One more migration, one more secret, and a redeploy of the
functions the gates changed.

### 2.1 Database

```bash
npx supabase db push --linked </dev/null
```

applies `20261024100000_solo_progress.sql` (the Plus progress-sync table and
its nightly `solo_progress_sweep()` at 04:27 UTC).

### 2.2 The server-side launch switch

The client's `VITE_PLUS=1` has a server twin: the `PLUS_GATES` secret. While
it is unset the narrator and studio functions behave exactly as before Plus
(shared cap, demo only when over budget, studio for admins and the token).
Set both on launch day:

```bash
npx supabase secrets set PLUS_GATES=1 --project-ref rdqdhawlxuclfxpsvdgs </dev/null
```

With it on: a subscriber gets 180 narrator minutes a month (10 per
ElevenLabs/OpenAI session grant, 1 per 6 Claude-narrator calls) and 100 studio
Claude drafts a month (Sonnet only); everyone else gets the narrator demo
only (2 demo calls per endpoint per IP per 30 days, as before) and no studio
drafting. The global narrator cap becomes `NARRATOR_MONTHLY_USD_CAP` + $2 ×
active subscribers.

### 2.3 Redeploy

```bash
npx supabase functions deploy narrator-claude tts agent-auth openai-agent-auth studio-claude studio-schedule studio-insights --project-ref rdqdhawlxuclfxpsvdgs </dev/null
```

(`studio-schedule` and `studio-insights` only pick up the refactored
`studioAllowed`; deploying them keeps the shared module in step.)

### 2.4 Granting yourself the studio without the token

Your own account is in `studio_admins` already, which the gate honours. A
friend who should have the studio without paying gets a `grant` row (§1.1).

## 3. Purchase UI, Stripe, RevenueCat, native sign-in (PR 3)

Everything here is an account, a product or a key only you can create. The
code reads each one from env or a secret and never hardcodes any of them.
Order matters a little: Stripe alone makes the **website** sell Plus; the
store work (3.3–3.6) makes the **apps** sell it and needs an app release.

### 3.1 Stripe (web)

1. **Account.** Crossword Clash has **its own Stripe account** under the
   same login (dashboard → account menu → New account), decided
   2026-10-27: a buyer's card statement, the Checkout page and Stripe's
   receipts all carry the account's name, and the Fable Designer account
   that first hosted the test objects would have put "FABLE DESIGNER" on
   every Plus charge. On the new account set Settings → Business → Public
   details: public business name "Crossword Clash", statement descriptor
   `CROSSWORD CLASH`, support email and the site URL; Branding → the icon
   and the brand colour (`#3B4FD9`); then Activate it (business, bank and
   tax details, yours) before live mode. Business and tax questions
   (merchant of record, which jurisdictions need a registration) are yours;
   Stripe Tax is optional (3.1 step 5). `pnpm stripe:setup` refuses a key
   whose account name and descriptor do not mention Crossword Clash, so the
   public details come first.
2. **Product, prices and webhook.** Put the account's secret key in
   `.env.local` as `STRIPE_SECRET_KEY` (test key first; the live key on
   launch day) and run

   ```bash
   pnpm stripe:setup
   ```

   It creates (or, on a rerun, re-checks) the product "Crossword Clash
   Plus" with the paywall's subtitle as its description and
   `CROSSWORD CLASH PLUS` as its statement descriptor, the two recurring
   prices — **$3.99 / month** and **$24.99 / year**, found again by lookup
   key — and the webhook endpoint of §1.3, and prints the `.env.local`
   lines and the `secrets set` command that follow (`src/lib/stripeSetup.ts`
   holds the definitions; a price whose amount or interval was changed by
   hand stops the run instead of being duplicated). Run it once per mode.
3. **Customer Portal.** The account's default portal configuration has no
   legal links and its "switch plans" list is whatever products the account
   grows; Plus keeps its own configuration, which the `billing-portal`
   function names in each session (`STRIPE_PORTAL_CONFIG`). After step 2
   has put the price ids in `.env.local`:

   ```bash
   pnpm stripe:portal-config
   ```

   creates (or, on a rerun, updates) a configuration named "Crossword Clash
   Plus" with crosswordclash.com's terms and privacy links, a return link to
   `/menu`, invoice history, card updates, cancel at period end with a
   reason, and plan switching limited to the two Plus prices (the definition
   is `src/lib/stripePortalConfig.ts`). It prints the `secrets set
   STRIPE_PORTAL_CONFIG=bpc_…` command to run next. Run it once per mode:
   the test key makes a test configuration, the live key a live one.
4. **Secrets.** The command `pnpm stripe:setup` printed, plus the site URL
   once:

   ```bash
   npx supabase secrets set STRIPE_SECRET_KEY=<sk_…> STRIPE_PRICE_MONTHLY=<price_…> STRIPE_PRICE_ANNUAL=<price_…> STRIPE_WEBHOOK_SECRET=<whsec_…> SITE_URL=https://crosswordclash.com --project-ref rdqdhawlxuclfxpsvdgs </dev/null
   ```

   Key, prices, webhook secret and portal configuration must all be from
   the same mode (test or live). Switching modes on launch day means
   rerunning steps 2–4 with the live key and setting all five secrets
   together.
5. **Stripe Tax (optional, decision 9).** Settings → Tax → turn on and add
   your registrations, then `STRIPE_AUTOMATIC_TAX=1` in the secrets; the
   Checkout session then collects the address and adds tax.
6. **Deploy the two new functions:**

   ```bash
   npx supabase functions deploy create-checkout billing-portal --project-ref rdqdhawlxuclfxpsvdgs </dev/null
   ```

7. **Test with a test card** (4242 4242 4242 4242, any future date): on a
   Vercel preview with `VITE_PLUS=1` (set the variable for the Preview
   environment only; untick "Save my information with Link" at checkout), sign
   in, Account → Crossword Clash Plus → Get Plus yearly → pay → you land back
   on the preview's `/menu?checkout=success` (Checkout returns to the origin
   the purchase started on when it is a preview deployment), the sheet
   reopens as a subscriber, `entitlements` has a `stripe` row. "Manage
   subscription" opens the portal; cancelling there arrives as
   `customer.subscription.updated` (`will_renew` false) and, at period end,
   `…deleted` (`expired`).

### 3.2 Vercel env

Project → Settings → Environment Variables → Production: `VITE_PLUS=1`. Set it
only once 3.1 is done in live mode; everything stays hidden before that.

### 3.3 App Store Connect (iOS)

1. **Paid Apps Agreement** (Account Holder): Business → Agreements → sign,
   then banking and tax forms. Sandbox purchases do not work until it is
   active.
2. **Small Business Program** (15%): developer.apple.com/app-store/small-business-program
   → enrol as Account Holder (eligible under $1M prior-year proceeds).
3. **Subscription group** "Crossword Clash Plus" with two auto-renewable
   subscriptions: product ids `plus_monthly` ($3.99, 1 month) and
   `plus_annual` ($24.99, 1 year); localized display names and descriptions
   (English + Spanish); a review screenshot each (the paywall sheet). Apple
   price equalisation is fine.
4. **App Store Server Notifications**: not needed (RevenueCat polls and
   receives them through its own App Store connection, 3.5).
5. **The first subscription must be submitted with a new app version**
   (1.1.0). Review notes: say that Plus is a subscription, where the paywall
   is (Account → Crossword Clash Plus), that "Restore purchases" is on the
   paywall, and that the Terms/Privacy links are on it. Add Terms of Use
   (EULA) and Privacy Policy URLs to the App Store metadata.
6. **Sign in with Apple capability**: in Xcode, target App → Signing &
   Capabilities → + Capability → Sign in with Apple. Commit the resulting
   `App.entitlements` and the project change. The **App ID itself** must have
   the capability too, or the archive fails with "provisioning profile
   doesn't include the Sign In with Apple capability": Certificates,
   Identifiers & Profiles → Identifiers → the bundle id → Sign In with Apple,
   or by API `POST /v1/bundleIdCapabilities` with `capabilityType:
   APPLE_ID_AUTH` on bundleId `75MZZ652JR` (done 2026-10-28; automatic
   signing with `-allowProvisioningUpdates` then regenerates the profile).
   Then in Supabase →
   Authentication → Providers → Apple, add the bundle id
   `com.crosswordclash.app` to the client ids list (comma-separated next to
   the web Services ID); Supabase accepts any listed id as the token
   audience.

### 3.4 Google Play (Android)

1. **Merchant profile**: Play Console → Setup → Payments profile (one-time).
2. **Subscriptions**: Monetize → Subscriptions → create `plus_monthly` and
   `plus_annual` with base plans auto-renewing monthly / yearly at $3.99 /
   $24.99; add English + Spanish listings; activate.
3. **License testers**: Setup → License testing → your Google account(s);
   test renewals are compressed (a month renews every 5 minutes).
4. **Google Sign-In client ids** (for native sign-in): Google Cloud Console →
   the project behind your existing Supabase Google provider → Credentials.
   You need (a) the **Web** client id that Supabase already uses — that is
   `VITE_GOOGLE_WEB_CLIENT_ID`; (b) an **Android** client id for package
   `com.crosswordclash.app` with your upload key's and Play's app-signing
   SHA-1 fingerprints (Play Console → App integrity); (c) an **iOS** client
   id for the bundle id, which is `VITE_GOOGLE_IOS_CLIENT_ID`. In Supabase →
   Providers → Google, list the Android and iOS client ids beside the web
   one ("Authorized Client IDs").
5. **iOS Info.plist URL scheme for Google**: add a `CFBundleURLTypes` entry
   whose scheme is the iOS client id reversed
   (`com.googleusercontent.apps.<id>`); the Capgo plugin's README shows the
   exact plist snippet. Nothing is needed in the Android manifest.

**State 2026-10-30 (done through the Play Developer API, not the console):**
the merchant account exists (the organization's existing FABLE DESIGNER LLC
payments profile 5459-1455-2708 attached to Play on 2026-10-30; public
merchant name, website, support email and the `GOOGLE*` statement name are
**per payments profile**, one per developer account, so they are shared by
every app on the Fable Designer account; each app keeps its own store-listing
contact). Service account `play-publisher@crossword-clash.iam.gserviceaccount.com`
(Cloud project `crossword-clash`, Play Developer API enabled; key at
`~/.config/crossword-clash/play-service-account.json`, mode 600, never in the
repo) invited into Play Console with View app info, View financial data,
Manage orders and subscriptions, Release to production, Release to testing
tracks, Manage testing tracks and Manage store presence on Crossword Clash
only; RevenueCat's Play app takes the same JSON. The Subscriptions page
refuses to create products until a bundle with `com.android.vending.BILLING`
exists on some track, so `5 (1.1.0)` (built with `VITE_PLUS` unset, so it
cannot reach the web checkout) was uploaded as a **draft** on Internal testing
through `edits` + `bundles` + `tracks/internal` (release notes are capped at
500 characters). Subscriptions `plus_monthly` (base plan `monthly`, P1M) and
`plus_annual` (base plan `annual`, P1Y) created with `regionsVersion.version=
2026/01` (the API names the latest version in its error when given an old
one), prices from `pricing:convertRegionPrices` for every one of the 174
regions plus `otherRegionsConfig` in USD/EUR, en-US + es-ES listings (benefits
are capped at 40 characters), base plans **activated**. RevenueCat product ids
for Play subscriptions are `plus_monthly:monthly` / `plus_annual:annual`.
RevenueCat (later that day): Play Store app `app731b4b8b90` with the
service-account JSON (uploaded by Andrew), the two products imported through
the Play Store "Import" button as `plus_monthly:monthly` / `plus_annual:annual`,
attached to entitlement `plus` and added to offering `default`'s
`$rc_monthly` / `$rc_annual` packages beside the App Store products; its
public SDK key is `VITE_REVENUECAT_ANDROID_KEY` in `.env.local`. The Plus
build `6 (1.1.0)` is rolled out on Internal testing. Still open: license
testers (Setup → License testing, the Google account on the test device), a
test purchase on Android, Play real-time developer notifications for
RevenueCat (optional), the production rollout.
### 3.5 RevenueCat

1. **Project** "Crossword Clash" with two apps: App Store (bundle id, the
   App Store Connect API key or shared secret as RevenueCat asks) and Play
   Store (package name + the Play service-account JSON RevenueCat asks for).
2. **Products**: import `plus_monthly` and `plus_annual` from both stores.
3. **Entitlement** with identifier exactly **`plus`**, attached to all four
   products.
4. **Offering** "default" (current) with packages **`$rc_annual`** →
   `plus_annual` and **`$rc_monthly`** → `plus_monthly` (the app looks the
   packages up by these identifiers).
5. **Webhook** as in §1.4. **Secret API key** → `REVENUECAT_SECRET_KEY`.
6. **Public SDK keys** (one per app, `appl_…` and `goog_…`) go into the
   mobile build's env: `VITE_REVENUECAT_IOS_KEY`, `VITE_REVENUECAT_ANDROID_KEY`
   (in `.env.local` on the machine that runs `pnpm mobile:sync`; they are
   public by design).
7. **Sandbox**: RevenueCat shows sandbox purchases in its dashboard; the
   webhook ignores them in production (§1.2). To see rows appear during
   testing, point the webhook at a staging project with
   `REVENUECAT_ALLOW_SANDBOX=1`, or trust the dashboard + the in-app
   "Restore purchases" path (which reads RevenueCat directly).

### 3.6 The app release (1.1.0)

With 3.3–3.5 done and the four `VITE_…` values in the mobile env:

```bash
pnpm mobile:sync
```

bumps nothing by itself; raise `MARKETING_VERSION` / `versionName` to 1.1.0
and the build numbers, add the Sign in with Apple capability (3.3.6) and the
Google URL scheme (3.4.5) in Xcode, build, and submit to both stores with the
subscriptions attached (Apple requires the first subscription to ride the
version's submission). `VITE_PLUS=1` in the mobile env turns the paywall on
in the apps.

**State 2026-10-28 (1.1.0 in progress):** App Store Connect holds subscription
group `22522501` "Crossword Clash Plus" with `plus_monthly` (`6827994521`,
$3.99 / 1 month) and `plus_annual` (`6827994470`, $24.99 / 1 year), en-US +
es-ES names and descriptions (Apple caps the description at 55 characters),
availability in all 175 territories (it must exist before the API accepts a
price), a review screenshot of the paywall each (taken from the simulator
build, uploaded through `subscriptionAppStoreReviewScreenshots`) and a price
in every territory: the API does **not** equalize from one territory, so the
matching point for each of the other 174 comes from
`GET /v1/subscriptionPricePoints/{usa}/equalizations` (the territory is the
`t` field of the base64 id) and gets its own `subscriptionPrices` POST. Both
reached `READY_TO_SUBMIT` on 2026-10-28. TestFlight: build 10 (Development
group) froze on the paywall — every Capacitor plugin object is a Proxy that
answers `then`, and `nativePurchase.ts` resolved a promise with it (see
CLAUDE.md); build 11 carries the fix, verified in the simulator up to the
sandbox Apple Account prompt, plus `facebook: false` for the sign-in plugin. Google Cloud project `crossword-clash`
(number 947795730277) has the web client Supabase uses
(`…-0skrplb0r6c6apr9lteai0a2uqo70uth`, = `VITE_GOOGLE_WEB_CLIENT_ID`), an iOS
client (`…-bhbf4mkmo94i09jjsqj34hblt0prqtk3`, = `VITE_GOOGLE_IOS_CLIENT_ID`,
reversed in `Info.plist`) and two Android clients for `com.crosswordclash.app`
(Play app-signing SHA-1 `E7:48:68:26:…:FB:69:A1`, upload key `35:9E:…:A8:9A`; until 2026-10-30 the Play client held the first 20 bytes of the signing certificate's SHA-**256** `41:A9:CB:D8:…` pasted as its SHA-1, and every Google sign-in from a Play-signed build failed with `[16] Account reauth failed` — the plugin logs `signingSha1=` on failure, and `apksigner verify --print-certs` on the Play-signed APK from `generatedApks` is the authoritative value). Supabase
→ Providers: Google lists the web + iOS ids, Apple lists
`com.crosswordclash.signin` + `com.crosswordclash.app`. The repo branch has the
1.1.0 version bump, `App.entitlements` with Sign in with Apple and the Google
URL scheme. Still open: Paid Apps Agreement + Small Business Program (3.3.1–2,
Account Holder), Play payments profile (3.4.1,
blocks Play subscriptions), RevenueCat (3.5), the keys in the mobile env, the
builds and both submissions.

**RevenueCat state 2026-10-28:** project `04ca2f75` ("Crossword Clash: Play
Together", its own account under Andrew's per-product address). App Store
app `appd70cad4d62` (bundle `com.crosswordclash.app`) configured with the
App Store Connect **In-App Purchase key** `6TF53X63A3` (issuer `69a6de96-d39f-47e3-e053-5b8c7c11a4d1`, the one ASC prints on
the In-App Purchase keys tab — the first sandbox purchase on 2026-10-28 was
never recorded because RevenueCat held a mistyped issuer id and could not
validate the StoreKit 2 transaction, while the SDK still returned success
and the app called reconcile against an empty subscriber; "Credentials need
attention" on the app page is the tell, and "Restore purchases" re-presents
the receipt once it is fixed — and that purchase was the last anonymous one: since the same afternoon the apps ask for an account before buying or restoring, spec §3.5; the one-time `.p8` download is backed up in
`~/.appstoreconnect/private_keys/`); public SDK key in `.env.local` as
`VITE_REVENUECAT_IOS_KEY`. Products `plus_monthly` / `plus_annual` (created
by hand — import finds nothing while the App Store products are still
"Missing Metadata"), entitlement `plus` attached to both, offering `default`
with `$rc_monthly` / `$rc_annual`, webhook `whintgr09d39ef896` →
`verify-purchase/revenuecat` for production + sandbox with a freshly
generated `REVENUECAT_WEBHOOK_SECRET`. Secret API key "supabase
verify-purchase" (V1) → `REVENUECAT_SECRET_KEY`. Both secrets were set on
Supabase on 2026-10-28 (the classifier refuses secret writes from Claude, so
Andrew ran the `secrets set` from `.env.local`) and RevenueCat's "Send test
event" answered 200. The Play app waits for the Play payments profile
(3.4.1).

**Build 19: the studio in the apps (2026-10-28).** The next app build after
the studio-on-phones PR merges carries the construction studio as a Plus
feature (`/studio` is registered in every `VITE_PLUS=1` build; the word list
is downloaded on demand, so the store download does not grow). Before
submitting: `VITE_PLUS=1` in the mobile env as before, `pnpm mobile:sync`,
raise `CURRENT_PROJECT_VERSION` to 19 in `ios/App/App.xcodeproj` (and the
Android `versionCode`), `pnpm testflight`. In the simulator the gate cannot be
passed by buying Plus; build with `VITE_STUDIO=1` to skip it, or sign in with
a `studio_admins` account. Apple's reviewer may ask how AI-generated clues
are moderated (the "AI" wording is on the screen): the answer is that the
AI drafts only what a subscriber asks for and the subscriber edits it in
place; nothing reaches other players until the author publishes, every
published puzzle carries Report (Copied / Offensive / Nonsense / Something
else, `ReportDialog`), each report is emailed through `report-alert`, three
reporters in a week hold the puzzle automatically, and the Reports panel in
`/studio` (`studio-moderate`: dismiss, remove, ban, restore) is the moderation
desk — docs/community-puzzles-spec.md has the rules and the terms' "Community
rules" section the policy.

### 3.7 Checklist before flipping the switches

**Status 2026-10-27: both switches are on.** `PLUS_GATES=1` is set, `VITE_PLUS=1`
is on Vercel Production (and Preview), and production was redeployed. The
same day community puzzles went live (`VITE_COMMUNITY=1` on both
environments). What is still open is marked below.

- [x] `entitlements` migration and `solo_progress` migration applied (§1.1, §2.1)
- [x] All functions deployed: `verify-purchase --no-verify-jwt`, `delete-account`, `create-checkout`, `billing-portal`, `narrator-claude`, `tts`, `agent-auth`, `openai-agent-auth`, `studio-claude`, `studio-schedule`, `studio-insights`
- [x] Secrets: `STRIPE_SECRET_KEY` (live), `STRIPE_WEBHOOK_SECRET` (live endpoint), `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_ANNUAL`, `STRIPE_PORTAL_CONFIG` (live, from `pnpm stripe:portal-config`), `SITE_URL`, `REVENUECAT_WEBHOOK_SECRET`, `REVENUECAT_SECRET_KEY` (both RevenueCat values from 2026-10-28, §3.5), `PLUS_GATES=1`
- [x] Vercel `VITE_PLUS=1` (production), then a production redeploy: an env change needs a new build
- [x] Stripe live account: support email, support URL, privacy and terms URLs set under Public details (the API refuses `POST /v1/account` on the account's own key; use the dashboard). Stripe Tax: Massachusetts registration `taxreg_1UVKvBEDEl8cL8CiufTwj3Bs` (DOR account in tax-strategy) and `STRIPE_AUTOMATIC_TAX=1` set 2026-10-28; Plus stays in the streamed-game category (6.25% for Massachusetts buyers; the viewable-only periodical categories would be exempt — Andrew's call, flagged for the accountant)
- [x] DMCA: registration DMCA-1084362, active 2026-10-27, renew by 2029-10-27 (service provider Fable Designer LLC; alternate names Crossword Clash, crosswordclash.com, Fable Designer, Fable Reader, fabledesigner.com); the same name, postal address and phone are in `DMCA_AGENT` in `src/screens/legal/legalContent.ts`, so `/copyright` names the agent. Plus opens the studio to subscribers and rooms already host players' puzzles, so the safe harbour had to be in place first.
- [x] Community puzzles: migration `20261028000000_community_puzzles.sql` applied; `studio-moderate`, `report-alert --no-verify-jwt` and `delete-account` deployed; `REPORT_ALERT_SECRET`, `REPORT_ALERT_TO`, `REPORT_ALERT_FROM` set; the `puzzle_reports` INSERT hook is a pg_net trigger (`public.report_alert_webhook()`, created by hand with the secret in its header; re-create it if the secret rotates); `VITE_COMMUNITY=1` on Production and Preview
- [x] `RESEND_API_KEY`: a send-only key from Crossword Clash's **own Resend account** (`andrew.m.archer+crosswordclash@gmail.com`, one account per product like Space Race and MTG), sender `alerts@crosswordclash.com`
- [x] Resend domain `crosswordclash.com` verified 2026-10-27 (DKIM TXT `resend._domainkey` plus CNAMEs `rsend` and `send` → `*.forge.rmta.net`, added at Squarespace, which holds the zone since Google Domains closed); a test report fired the trigger → `report-alert` → Resend with `{"ok":true}`
- [x] One real purchase 2026-10-28 (yearly, $24.99 + $1.56 tax, invoice PAOCMNW5-0001): both webhooks delivered, row active, portal opened with the Plus configuration; cancelled and refunded in full, `customer.subscription.deleted` expired the row; the owner's row was then turned into a permanent `grant`. It also found the tax-mode bug fixed in PR #146 (`customer_update` sent for a first-time buyer)
- [ ] App build 19 (after the studio-on-phones PR merges): `pnpm mobile:sync` with `VITE_PLUS=1`, bump the build numbers to 19, TestFlight, then both store submissions; the review notes should say where AI-drafted clues are moderated (§3.6, "Build 19")


**Build 20 (2026-10-28):** the first app build with community puzzles and Publish — `VITE_COMMUNITY=1` had never been in `.env.local`, so builds 11–19 lacked them; `scripts/testflight.sh` now refuses to build without the production switches. The menu gains a "Build a crossword" row.

### 3.8 The free first month (2026-11-11)

Both plans start with a month at no charge (spec decision 10, revised).
The price ids and the prices do not change.

1. **Web (Stripe): deploy only.** `supabase functions deploy create-checkout`.
   The function adds a 30-day trial to the Checkout session of an account
   that has never had an entitlement row and whose email Stripe has never held
   a subscription for; Checkout still takes the card and
   Stripe charges the plan when the trial ends. Nothing changes in the
   Stripe dashboard. To change the length or turn it off without touching
   the client: `supabase secrets set STRIPE_TRIAL_DAYS=0` (or another whole
   number of days) and redeploy the function. Test on a preview with a test
   card: the Checkout page reads "30 days free", the Slack line is
   "🆓 Free trial started", and the account page says "Renews on" the day
   the trial ends.
2. **App Store Connect.** One command, with the API key `scripts/testflight.sh`
   already uses (`ASC_API_KEY_ID`, `ASC_API_ISSUER_ID`, the `.p8` under
   `~/.appstoreconnect/private_keys/`):

   ```
   pnpm appstore:intro-offers            # lists what it would create
   pnpm appstore:intro-offers --apply    # creates the offers
   ```

   It adds a FREE_TRIAL / ONE_MONTH introductory offer to `plus_monthly` and
   `plus_annual` in every territory each is sold in (the API takes one
   territory per request), skips territories that already have an offer, and
   can be run again after a partial failure. By hand it is Subscriptions →
   Crossword Clash Plus → each product → Subscription Prices → + → Create
   Introductory Offer → all territories, no end date → Free → 1 month. Apple
   gives the offer once per subscription group per Apple ID. An introductory
   offer takes effect without an app review. The script was written from
   Apple's API reference and had not been run against the account when it
   was committed, so read the dry run first.
3. **Google Play.** Monetize → Subscriptions → each product → its base plan
   → **Add offer** → eligibility **New customer acquisition** ("never had
   this subscription") → one phase, **Free trial**, **1 month** → activate.
   RevenueCat picks the offer up as the default option on its own.
4. **RevenueCat.** Nothing to configure: the offering's packages carry the
   stores' offers. Its webhook sends `INITIAL_PURCHASE` with
   `period_type: TRIAL`, which the writer already treats as an active row
   and the Slack alert as a trial.
5. **The apps' wording follows the stores.** An app build that has this
   change says "1 month free, then …" for a plan only when the store
   reports a free one-month introductory offer for it and (on iOS) the
   Apple ID is still eligible; older builds keep the plain price on the
   button while the store's own sheet shows the trial. So steps 2 and 3 can
   be done before or after the next app release.
6. **Store listing.** `docs/app-store/description.txt` now mentions the free
   month. Apple only lets the description change with a new app version, so
   it goes in with the next submission (the Play description names no
   price).

## 4. Slack purchase alerts (#crossword-clash)

Every purchase lifecycle event that reaches `verify-purchase` is announced
as one line in **#crossword-clash** of The Archers Slack workspace: a new
subscriber, a renewal, a billing issue, a cancellation, an expiry, a refund,
a plan change; with the plan, the store (App Store / Google Play / Stripe
(web)), the next date, the price where the event carries one, "(sandbox)"
or "(test mode)" when it is not a real purchase, the first eight characters
of the uid for support, and a trailing count of Plus rows in force. The
wording is `src/lib/purchaseAlert.ts` (pure, tested, mirrored for Deno);
the sender is the `purchase-alert` edge function, called by a pg_net
trigger on `purchase_events` INSERT, the same shape as `report-alert`.
Nothing here is the space-race bot: it is a Slack app of its own with its
own token.

1. **Slack app.** At api.slack.com/apps → Create New App → From scratch,
   name **Crossword Clash Alerts**, workspace The Archers. Under OAuth &
   Permissions add the bot scope **`chat:write`** (and `chat:write.public`
   if you would rather not invite the bot to the channel), then Install to
   Workspace and copy the **Bot User OAuth Token** (`xoxb-…`). In
   #crossword-clash, `/invite @Crossword Clash Alerts`. The channel id
   (`C…`) is in the channel's details sheet; the name `#crossword-clash`
   works too with `chat:write.public`.

2. **Secrets** (the bot token, the channel, and a secret you invent for
   the trigger header):

   ```bash
   openssl rand -hex 32
   ```

   ```bash
   npx supabase secrets set SLACK_BOT_TOKEN=xoxb-… SLACK_PURCHASE_CHANNEL=C… PURCHASE_ALERT_SECRET=<the hex> --project-ref rdqdhawlxuclfxpsvdgs </dev/null
   ```

3. **Deploy the function** (no JWT check: the trigger carries none):

   ```bash
   npx supabase functions deploy purchase-alert --no-verify-jwt --use-api --yes --remote=rdqdhawlxuclfxpsvdgs
   ```

4. **Install the trigger.** Open `docs/purchase-alert-setup.sql`, replace
   `<PURCHASE_ALERT_SECRET>` with the same hex, and run it in the SQL
   editor (it refuses to run with the placeholder still in place; never
   commit the filled-in copy). It creates `public.purchase_alert_webhook()`
   with the secret in its header and the `purchase_alert` trigger on
   `purchase_events`. Re-run it to rotate the secret. Check:

   ```sql
   select tgname, tgenabled from pg_trigger where tgname = 'purchase_alert';
   ```

5. **Test it** without inserting anything by hand: RevenueCat → Project →
   Integrations → Webhooks → the `verify-purchase/revenuecat` webhook →
   **Send test event**. The function records the `TEST` row, the trigger
   fires, and `purchase-alert` answers `skipped` for it (a TEST event earns
   no line), which shows in the function's logs (Dashboard → Edge
   Functions → purchase-alert → Logs). The first real line comes from a
   sandbox purchase on a TestFlight build or a license tester on Play
   (production allows sandbox webhooks, `REVENUECAT_ALLOW_SANDBOX=1`, so
   App Review's purchases post too, marked "(sandbox)"), or from a Stripe
   test-mode event replayed from the Stripe dashboard, marked "(test
   mode)". A `send_failed` with `not_in_channel` means step 1's invite is
   missing; `channel_not_found` means the channel id is wrong.

The function answers 200 `skipped` for events that earn no line (`TEST`,
`checkout.session.completed`, a Stripe update that changed only metadata),
401 for a wrong header, 500 `not_configured` without the Slack secrets and
502 `send_failed` when Slack refuses; pg_net does not retry, so a failed
post is lost (the row is still in `purchase_events`).
