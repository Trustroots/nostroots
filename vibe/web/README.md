# Nostroots Web

**Deprecated.** Feature development for Nostroots Web has ended. New member-facing work belongs in [Trustroots](https://github.com/Trustroots/trustroots).

Static web workspace for Nostroots browser experiences.

**Live version:** [https://nos.trustroots.org/](https://nos.trustroots.org/)

The root page includes a circle-filtered community map and the Trustroots circle and volunteer chats. A NIP-07 signer can publish map notes to the members relay or explicitly to the two public relays. Chat authenticates the signer directly to nip42.trustroots.org with NIP-42 and signs messages for the selected topic. The directory groups web experiences, wikis, third-party apps and desktop extensions. The Mobile app link opens team.trustroots.org/apps/.

## Experiences

- [`/background/`](background/) — background, vision, and FAQ for Nostroots and the Trustroots/Nostr direction.
- [`/test/`](test/) — mobile-friendly manual test for opening the installed app with `nostroots://` links.
- [`/open/onboarding`](open/onboarding/) — verified HTTPS onboarding link and app-store fallback page.
- [`https://www.trustroots.org/profile/edit/networks`](https://www.trustroots.org/profile/edit/networks) — classic Trustroots network editing.
- [`/web/`](web/) — Nostroots Web is deprecated and kept online as an unmaintained, interactive sketch of the map, chat, and profiles.
- [`/nostrail/`](nostrail/) — experimental foreground-only encrypted approximate-location sharing for Nostroots Browser.
- [`/nostroots-map/`](nostroots-map/) — compatibility route that preserves query parameters and redirects old links to `/web/#map`.
- [`/examples/squatbridge/`](examples/squatbridge/) — experimental bridge from [radar.squat.net](https://radar.squat.net) events to Nostr.
- [`/examples/radiostr/`](examples/radiostr/) — experimental social internet radio with Nostr chat and listening-now discovery.
- [`https://wiki.trustroots.org/`](https://wiki.trustroots.org/) — external Trustroots Wiki site.
- [`https://nomadwiki.org/`](https://nomadwiki.org/) — external Nomadwiki site.
- [`https://trashwiki.org/`](https://trashwiki.org/) — external Trashwiki site.
- [`https://hitchwiki.org/`](https://hitchwiki.org/) — external Hitchwiki site.
- [`https://maps.hitchwiki.org/`](https://maps.hitchwiki.org/) — external Hitchwiki Maps app.
- [`https://hitchhiking.org/chat/#test`](https://hitchhiking.org/chat/#test) — external Hitchhiking Chat community.
- [`https://www.letsmiti.app/`](https://www.letsmiti.app/) — external Let's Miti app.
- [`https://treasures.to/`](https://treasures.to/) — external Treasures web app.
- [`/examples/`](examples/) — optional demos and fork patterns.

Legacy root hash/query links still land in the current app. For example, `/#stats` redirects to `/web/#stats`, and `/?welcome=1` redirects to `/web/?welcome=1`. The previous `/v0/` app path redirects to `/web/` for old shared links.

## Features

- **Nostroots Web**: View traveler notes, post by plus code with a Trustroots identity, manage keys, use NIP-07, chat, browse profiles, and configure relays.
- **Nostrail**: Share a temporary approximate area with selected people using the browser-provided NIP-07 signer, NIP-44 encryption, NIP-42 relay auth, and foreground-only updates.
- **Let's Miti**: External experimental web app linked from the hub.
- **Treasures**: External web app linked from the experimental hub.
- **Examples hub**: [examples/index.html](examples/index.html) — overview of demo pages and fork patterns.

## URL routing (hash)

Nostroots Web (`web/index.html`) uses **`location.hash`** only (no path router; static hosting friendly). The parser lives inside `web/index.html` (look for the `NR_HASH_ROUTER_BEGIN` / `NR_HASH_ROUTER_END` markers) and is exposed as `window.NrWebHashRouter`.

| Fragment | Meaning |
|----------|---------|
| *(empty)* | Map home |
| `keys` / `settings` | Keys or Settings modal |
| `stats` | Progress stats dashboard |
| `map`, `chat`, `help`, `welcome`, `start` | Reserved actions (e.g. `#chat` opens chats with empty picker; `#map` shows the canonical map view) |
| Contains `+` as a full Open Location Code (prefix may end with `+` and no refinement, e.g. `9G000000+`) | Map — notes for that plus code |
| `profile` | **My profile** — always opens your own profile in editable mode (prompts for key if not loaded) |
| `profile/npub1…`, `profile/<64-char-hex>`, or `profile/<NIP-05>` (NIP-05 may be URL-encoded, e.g. `profile/alice%40trustroots.org`) | **Profile** — public Nostr-backed profile view (invalid remainder shows an error in the profile shell) |
| Same as above with suffix `/edit` or `/contacts` (case-insensitive) | **Edit profile** (kind 0 metadata, signed-in user only) or **Contacts** (Trustroots claim / relationships / experiences panel moved from Keys; self only for signing) |
| `npub1…` or 64-char hex | Chat — DM |
| Looks like NIP-05 (e.g. `alice%40trustroots.org`) | Chat — DM |
| Otherwise | Chat — circle / channel slug |

Circle slugs cannot match reserved words (`welcome`, `start`, etc.); see `NrWebHashRouter.EXTENDED_RESERVED` inside the `NR_HASH_ROUTER_BEGIN` block in `web/index.html`.

Query shortcuts (stripped after load): `?action=map|host|search`, `?welcome=1`, `?start=1` (see `processNrWebUrlAction()` in `web/index.html`).

## Getting Started

Nostroots Web is shipped as **two source files**:

- [`web/index.html`](web/index.html) — markup, all CSS in a single `<style>` block, the classic-script helpers (`NrWeb*` globals + `NrWebHashRouter`), the inlined Keys/Settings modals, and a `<script type="module" src="./index.js">` that loads the rest.
- [`web/index.js`](web/index.js) — a single ES module containing every Nostroots-authored helper (key utils, claim/note-intents helpers, nsec-guard, KV-IndexedDB layer, NIP-05 resolver, circle metadata, embedded chat, profile page, and the main map glue), exported by name so unit tests can import directly.

The root [`index.js`](index.js) re-exports Nostroots Web helpers for test/backward compatibility.

The homepage serves its [directory icons](app-icons/), Leaflet and nostr-tools from this site. It loads the NIP-46 module only when someone connects a remote signer. The map still requests tiles directly from OpenStreetMap. Analytics and relay connections are unchanged. Other pages can still use CDNs. Fonts are self-hosted in [`fonts/`](fonts/) under the SIL Open Font License. Serve the folder as-is from any static host.

When updating the homepage libraries, copy Leaflet's `dist/leaflet.js`, `dist/leaflet.css` and `dist/images/`, and nostr-tools' `lib/nostr.bundle.js` into their versioned directories under `vendor/`. Keep the upstream bytes intact, update the integrity hashes in [`index.html`](index.html) and refresh the license notices. See the [NIP-46 update instructions](vendor/nostr-tools-2.25.2/README.md) for the separate signer module.

When iterating locally, run `./dev.sh` and open the printed URL. Refresh after editing — there is no bundler cache.



## Development Notes

### Style guide

Use [`../docs/STYLE_GUIDE.md`](../docs/STYLE_GUIDE.md) for `nr-web` copy tone and lightweight visual guidance, especially for first-impression and onboarding changes.

### Relay scope (globe / lock UI)

See [`../docs/RELAY_SCOPE_UI.md`](../docs/RELAY_SCOPE_UI.md) for how `relayScope` is set on map notes and chat, why subscription-only events often have no globe/lock pill, and safe options if we extend this later.

### Trustroots validation and relays

See [`../docs/TRUSTROOTS_MAP_NOTES.md`](../docs/TRUSTROOTS_MAP_NOTES.md) for the dual map-note trust model in this repo: `30397 -> nr-server -> 30398` and the nr-web auth-relay path (`wss://nip42.trustroots.org` + NIP-42) where `30397` is treated as Trustroots-scoped in product behavior.

### Testing

#### Verified onboarding links

The public onboarding URL is `https://nos.trustroots.org/open/onboarding?username=guaka`.
iPhone and iPad browser fallbacks continue to the App Store, Android fallbacks
continue to Google Play, and desktop/unknown clients show both store choices,
the Android APK releases, and the generic app-download QR code.
iOS Universal Links are associated with Apple Team ID `WR2T34P467`; Android
App Links are currently associated with the certificate used to sign the
official GitHub preview APK. Before relying on links for Google Play installs,
add the SHA-256 fingerprint from **Play Console → Setup → App integrity → App
signing key certificate** to `.well-known/assetlinks.json` as a second entry in
`sha256_cert_fingerprints`. Google Play App Signing uses a different certificate
from the upload/direct-distribution key.

Only public, low-sensitivity context such as a Trustroots username belongs in
this URL. Authenticated handoff must use a short-lived, single-use authorization
code, ideally bound to the app with PKCE; never include an nsec, session cookie,
permanent API token, or email-verification code.

Content links can extend the same verified-link family with allowlisted paths,
for example `/open/event/<event-id>?username=guaka`. The path is the destination
and the optional query parameter is onboarding context; do not accept an
arbitrary destination URL. The app should remember a supported destination
while onboarding and continue there afterwards. A fallback-page QR code must
encode the complete content URL to preserve both values. Store installation
does not by itself restore the original link on iOS, so the first version should
ask members to return to the original Trustroots link after installing. Android
can optionally add Play Install Referrer support as a later enhancement.

The repo still iterates quickly on `nr-web`: tests exist to guard important behavior, not to drive every small UI change. Prefer meaningful coverage over a large suite; run the stack when you are changing critical paths or preparing to merge.

Tests are designed to run in Docker by default for consistency and safety. See [tests/README.md](tests/README.md) for details.

**Quick test commands:**
```bash
make test-fast     # Fast: Vitest + Playwright Chromium only (default for quick feedback)
make test          # Full: Vitest + every Playwright project (CI-parity, slower)
make test-watch    # Watch mode
make test-e2e      # E2E tests only (all projects)
make test-e2e-fast # E2E Chromium only
```

**NIP-42 (`wss://nip42.trustroots.org`):** Automated tests mostly use public relays. NIP-42 read/publish paths are not fully covered in CI.

### Manual image verification (imported Trustroots data)

When validating importer output and route rendering together:

1. Open the profile route:
   - `#profile/nostroots%40trustroots.org`
   - confirm the avatar is loaded from `uploads-profile` (or expected fallback).
2. Open the circle route:
   - `#hitchhikers`
   - confirm circle metadata image (from importer `30410` `content.picture`) is visible where circle image chrome is shown (chat/sidebar/thread header).

If a route does not show the expected image, check importer event shape first (`30390`/`30410`) and then the client metadata wiring inside `web/index.js` — the chat, profile, and circle-metadata code is all folded into that single module.

### Real Apple iOS Simulator (Xcode) automation

Use this when you want real Safari automation on an Apple iOS Simulator, without running npm/pnpm on host:

- Host requirements: Xcode + Simulator, Appium CLI (`appium`), Docker, Python 3
- Host does **not** run npm/pnpm commands in this flow
- Docker runs the WebDriver smoke client

Run:

```bash
./scripts/test-ios-simulator-real.sh
```

Optional device override:

```bash
IOS_SIMULATOR_DEVICE="iPhone 17 Pro Max" ./scripts/test-ios-simulator-real.sh
```

If Appium reports missing XCUITest driver, run once on host:

```bash
APPIUM_HOME="$HOME/.appium" appium driver install xcuitest
```

Notes:
- This path uses Appium + XCUITest against real iOS Simulator Safari.
- It is separate from Playwright `ios-safari`, which is WebKit emulation.

### Real Android Emulator automation

Use this when you want real Chrome automation on an Android Emulator, without running npm/pnpm on host:

- Host requirements: Android SDK emulator + AVD, Appium CLI (`appium`), Docker, Python 3
- Host does **not** run npm/pnpm commands in this flow
- Docker runs the WebDriver smoke client

Run:

```bash
./scripts/test-android-emulator-real.sh
```

Optional AVD override:

```bash
ANDROID_AVD_NAME="Medium_Phone_API_35" ./scripts/test-android-emulator-real.sh
```

### Committing Changes

The repository has pre-commit hooks that run ESLint on the `nr-app` folder. Since `nr-web` is a standalone HTML file and doesn't use the same tooling, you should skip the pre-commit hook when committing changes that only affect `nr-web`:

```bash
git commit --no-verify -m "Your commit message"
```
