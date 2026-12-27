# Vibe Web

## Purpose

The retained Nostroots Web sketch is deprecated. The root homepage hosts the community directory, map and chat. New member-facing work belongs in [Trustroots](https://github.com/Trustroots/trustroots).

Define current behavior for the standalone Vibe Web static workspace, including
the root hub, `/web/` Nostroots Web app, routing, relay/key behavior,
experiments, examples, and testing expectations.

## Requirements

### Requirement: Static web app structure

Vibe Web MUST remain a static web workspace that can be served without a build
step for the main pages.

#### Scenario: Self-hosted fonts

- **GIVEN** a user opens the hub, app, background page, or an experimental page
- **WHEN** the page loads its web fonts
- **THEN** font stylesheets and files MUST be served from the site's own origin
- **AND** pages MUST NOT request or preconnect to Google Fonts services
- **AND** the existing Nunito, DM Sans, and Newsreader families MUST remain
  available with their required weights and bundled license notices.

#### Scenario: Root hub

- **GIVEN** a user opens the Vibe Web root page in a normal browser
- **WHEN** the page renders and the client is not detected as an in-app WebView
- **THEN** it MUST act as a hub for Nostroots Web, background information,
  the community map and chat, the Trustroots homepage, the mobile app link, and optional
  experimental experiences.

#### Scenario: Concise hub titles

- **GIVEN** a user opens the root hub or background page
- **WHEN** its main heading renders
- **THEN** the root hub heading MUST be "Nostroots" and the background heading
  MUST be "Background".
- **AND** the background page MUST use the hub’s Trustroots wordmark, Nostroots home link, Mobile app link, and Background navigation.

#### Scenario: Concise shared footer

- **GIVEN** a user views the hub or background-page footer
- **THEN** the Trustroots link label MUST omit the `.org` suffix
- **AND** both footers MUST link to Apps, Trustroots, Support, and the page editor, and omit the Nostroots self-link.
- **AND** deployment metadata MUST show only its UTC date and time, followed by
  the GitHub icon without a commit hash.
- **AND** on narrow/mobile viewports, the footer MUST sit at the bottom of the
  dynamic visible viewport, above any safe-area inset.

#### Scenario: Shared menu background link

- **GIVEN** a user opens the shared Nostroots Web menu
- **WHEN** the supporting links render below Settings
- **THEN** the first link MUST be labeled "Background"
- **AND** it MUST open `https://nos.trustroots.org/background/`.

#### Scenario: Current Nostroots Web app

- **GIVEN** a user opens `/web/`
- **WHEN** the browser loads the app
- **THEN** the experience MUST provide the current map, chat, profile, keys,
  settings, stats, relay, and Trustroots-style activity flows.

#### Scenario: Previous Nostroots Web app path

- **GIVEN** a user opens an old `/v0/` Nostroots Web link
- **WHEN** the compatibility page loads
- **THEN** it MUST redirect to the matching `/web/` URL while preserving query
  parameters and hash routes.

#### Scenario: Native app custom-scheme test page

- **GIVEN** a user opens `/test/` on a phone with the Nostroots app installed
- **WHEN** they activate the primary test action
- **THEN** the page MUST navigate to `nostroots://` so the operating system can
  open the installed app
- **AND** it MUST offer a separate `nostroots://welcome` action for testing a
  known Expo Router screen
- **AND** it MUST explain that custom-scheme links do not install the app or
  provide an automatic website fallback.

#### Scenario: Verified HTTPS onboarding fallback

- **GIVEN** a member opens `/open/onboarding?username=<username>` without a
  verified Nostroots app handling the URL
- **WHEN** the static fallback page renders
- **THEN** it MUST explain that the link continues Trustroots onboarding in the
  installed Nostroots app
- **AND** on Android it MUST continue to the official Google Play listing
- **AND** on iPhone or iPad it MUST continue to the official App Store listing
- **AND** on desktop or an unknown device it MUST offer both store listings
- **AND** the desktop fallback MUST also offer the Android APK releases and the
  existing generic app-download QR code
- **AND** it MUST preserve the username only as visible, non-secret context
- **AND** the site MUST publish platform association files that restrict native
  handling to the Nostroots app identity and `/open/onboarding` path.

### Requirement: Retained Nostroots Web sketch

Vibe Web MUST keep `/web/` available as a deprecated, unmaintained,
interactive sketch.

#### Scenario: Open the browser sketch

- **WHEN** a user opens `/web/` directly
- **THEN** Map MUST remain the primary/default view within the sketch.
- **AND** the app shell MUST visibly state the sketch's status.

#### Scenario: Open key setup

- **WHEN** a user opens Keys or Welcome, including via a direct link
- **THEN** the panel MUST state the sketch's status above the setup controls
- **AND** it MUST link to Trustroots.org for Trustroots sign-in.

#### Scenario: Retired map URL compatibility

- **GIVEN** a user follows an existing `/nostroots-map/` URL
- **WHEN** the compatibility page loads
- **THEN** it MUST replace the current browser history entry with `/web/#map`
- **AND** it MUST preserve existing query parameters
- **AND** it MUST provide a no-JavaScript redirect or link fallback.

#### Scenario: Community app listings

- **GIVEN** a user views the root hub
- **WHEN** the web directory renders
- **THEN** it MUST omit the Nostroots Web sketch, Squatbridge and Radiostr from the Community apps list.

### Requirement: Hub visibility by client context

The root hub at `nos.trustroots.org/` MUST adapt install prompts and related
copy based on whether the page runs inside a Nostroots native WebView shell.

The page MUST treat the client as in-app when any of these is true:

- `navigator.userAgent` contains the marker `NostrootsBrowser/`
- `window.nostr.__nostrootsBrowser === true` (injected NIP-07 bridge)
- `window.__nostrootsNip7Installed === true` (injected before content load)

Shells that set this marker include `nr-app` BrowserScreen and native iOS
`WKWebView`.

#### Scenario: Root directory

- The root header links the white Trustroots tree and wordmark to https://www.trustroots.org/.
- The root MUST use grouped text links for web experiences, wikis, third-party apps and desktop extensions.
- All experimental links MUST be visible on first load in their respective groups.
- A single Mobile app link leads to https://team.trustroots.org/apps/. The separate app download route remains available.

#### Scenario: Responsive hub layout

- On desktop the full-width hub shows Chat, Map, and Apps side by side in that order. On mobile the map comes first, followed by chat and apps.

#### Scenario: Community map

- An All / Hosting / Meeting / Events / Locations switch changes the marker layer in place, retaining the viewport and selected circle. Hosting includes member-signed hosting notes, kind 30391 imported hosting claims and kind 30398 hosting mirrors. Meeting includes wanttomeet notes and coffee, drinks or explore signals. Ordinary geolocated profiles remain visible in All. Legacy imports can identify the host by Trustroots profile path alone. Untagged map notes can identify a host through a leading `#hosting` or an explicit first-person offer to host a visitor. The Events view excludes kinds `30397` and `30398`. The map queries both public relays specifically for Squatbridge’s signed date-based and timed calendar entries. The map also queries timed Squatbridge entries by week for the next 35 days to improve coverage on capped relays. Squatbridge entries at the same coordinates share a scrollable popup with individually inspectable events. Pins use the event title and venue and participate in circle filtering. Touchpad scrolling and the mouse wheel zoom the map at the pointer. Locations show current SpaceAPI-reported hackerspaces from the public Trustroots and Nomadwiki relays, matching the Hackers circle. They appear under the hackers circle filter. All is selected initially and combines all layers.

- In the Events view, show From and To filters below the map when the selected circle has mappable calendar entries with valid start dates. The range defaults to today through 28 days from today in the viewer’s local timezone. The fields use `dd mm yyyy` and show entries that overlap the selected days.
- Show geolocated events from the Trustroots and Nomadwiki open relays and, after NIP-42 authentication, the restricted Trustroots relay. Combine relay copies and initially show all circles and untagged events. Selecting a circle from the chat sidebar filters the map and sets the circle tag on new map notes. All circles clears the map filter and omits the circle tag from new map notes. Match each known circle’s hyphenated and legacy labels to its canonical slug.
- Use the Trustroots search colors for hosting, meeting, events and profiles, and the Hackers circle color for hackerspaces.
- Each marker popup and chat message offers an inspect icon that opens the underlying signed event as JSON within the homepage.
- Members can sign kind 30397 map notes with NIP-07, using a single geohash `g` location tag and an optional trustroots-circle label. Default each new note to the restricted relay. Explicit public publication sends one signed event to both open relays and reports each acknowledgement. Rejection must preserve the draft and never switch its audience.

#### Scenario: Community chat

- Use one circle sidebar beside the message pane on desktop and above it on mobile. Show each circle once, including map circles discovered from events, and open the conversation when the selected circle has one.
- Default to latest chat message first, with alphabetical order for ties and circles without messages. Offer A–Z as an alternate order above the list. Read chat activity through the authenticated members relay.
- Selecting a circle sets the homepage fragment. Direct links and browser history restore the selection. Links put the circle first, as in `#hitchhikers/hosting`. Across all circles the first slot is empty (`#/hosting`, `#/meeting`, `#/events`, or `#/locations`). Bare view shortcuts such as `#hosting` are also accepted. All omits the view segment. Volunteers and other circles without dedicated shortcuts use explicit routes such as `#circle/volunteers` and `#circle/punks/events`.
- Show Volunteers, Hackers, Hitchhikers and Radio using the same kind-1 topics and restricted relay as their Trustroots pages.
- Place an icon-only send button beside the message field on desktop and mobile. Give both controls accessible names and omit the visible field label.
- In every room, new homepage messages expire 28 days after creation. Exclude messages aged 28 days or more even without an expiration tag, and honor shorter explicit expirations.
- Each chat message identifies the signing key as Trustroots or personal by comparison with the published service key. Show the Trustroots tree for the service key, a key icon for personal signatures and a question mark if the lookup fails. Provide the signer text on hover and as the accessible name.
- For website chat messages signed by the published `_@trustroots.org` service key, link the member named in that event’s `trustroots_username` tag. Ignore this attribution tag on other signers’ events. For member-signed posts, show available Trustroots username metadata or a shortened npub with the full key available.
- Use the signer’s NIP-42-authenticated connection to nip42.trustroots.org for topic reads and writes. On authentication failure, keep the conversation closed. Link the Trustroots tree logo beside the room name to the corresponding Trustroots page.

#### Scenario: In-app WebView visit

- **GIVEN** a user opens the hub inside a Nostroots app WebView that identifies
  itself as in-app
- **WHEN** the page renders
- **THEN** the hub MUST still show the listed community apps;
  the header wordmark, experimental apps and external
  third-party links MUST be visible
- **AND** it MUST hide the hub Mobile app link, background-page download cards that share
  `#download-section`, the hub lead copy, the Web experiences heading and
  introductory copy, and the NIP-7 info modal bullet recommending mobile app
  install
- **AND** it MUST hide top-nav mobile app links before the header is
  painted, on both the hub and `/web/`, using the `NostrootsBrowser/`
  user-agent marker when available
- **AND** it MUST recheck for an injected Nostroots Browser bridge during
  startup, because some WebViews make that bridge available after page scripts
  begin running
- **AND** it MUST NOT hide the listed community apps
  solely because the client is in-app

#### Scenario: Native iOS header logo

- **GIVEN** the hub or `/web/` loads with a normal iOS Safari user-agent that
  includes the native marker `NostrootsBrowser/1.0 iOS-native`
- **THEN** it MUST hide logo 67 from the web header
- **AND** it MUST keep that logo visible for other in-app shells.

#### Scenario: Compact linked Trustroots identity

- **GIVEN** the hub resolves the connected key to a Trustroots NIP-05 identity
- **WHEN** it renders the connected identity in the header
- **THEN** it MUST show the full NIP-05 username on desktop and a compact `@`
  icon on narrow/mobile headers, while retaining an accessible link to that
  Trustroots profile
- **AND** its hover and keyboard-focus treatment MUST clearly communicate that
  the control opens an explanation
- **AND** on the root hub, the landing lead and the Web experiences heading and
  introductory copy MUST keep the same visible state before and after the linked
  identity resolves, avoiding an identity-dependent layout shift.

#### Scenario: Header identity explanation

- **GIVEN** a user activates the Nostr-key or linked-identity control in a
  shared Vibe Web header
- **WHEN** the control is activated on the hub, background page, or an example
  using the shared header
- **THEN** it MUST open an explanatory modal instead of navigating away
- **AND** when no NIP-07 signer is available, the modal MUST link to the
  Nostroots Android and iOS apps and the Chrome Web Store extension, while
  noting that Firefox support remains under review
- **AND** when a signer is available but has no public key, the modal MUST ask
  the user to generate or import a key in that signer
- **AND** when a public key has no linked Trustroots NIP-05, the modal MUST
  direct the user to `https://www.trustroots.org/profile/edit/networks` to add
  the key to their Trustroots profile
- **AND** when a Trustroots NIP-05 is linked, the modal MUST explain that the
  signer holds the key and that the Trustroots link lets Nostroots recognize
  the account, show an abbreviated `npub` with the full value available to
  assistive technology and hover, and link to Trustroots profile settings for
  changing the association

#### Scenario: Compact web settings modal

- **GIVEN** a user opens Settings in `/web/`
- **WHEN** the settings modal renders
- **THEN** it MUST use reduced top padding and keep the close control in the
  modal's top-right corner

#### Scenario: NIP-07 reorder unchanged

- **GIVEN** a desktop browser with a NIP-07 signer connected on the hub
- **WHEN** the signer is detected
- **THEN** the browser-extensions section MUST hide and the download section MAY
  reorder below web experiences (no-op when the download section is already hidden
  in-app)

### Requirement: Hash-based routing

Nostroots Web MUST use hash routing for current static-host compatibility.

#### Scenario: Reserved routes

- **GIVEN** a user navigates to `#keys`, `#settings`, or `#stats`
- **WHEN** the hash router classifies the route
- **THEN** it MUST open the corresponding modal or stats dashboard.

#### Scenario: Profile routes

- **GIVEN** a user navigates to `#profile`, `#profile/<npub-or-hex-or-nip05>`,
  or a supported `/edit` or `/contacts` suffix
- **WHEN** the hash router classifies the route
- **THEN** it MUST route to self profile, public profile, edit profile, contacts,
  or profile-invalid states according to the documented route shape.

#### Scenario: Map and chat fallback routes

- **GIVEN** a hash contains a full Open Location Code, an `npub`, a hex pubkey,
  a NIP-05 handle, or a circle/channel slug
- **WHEN** the route is classified
- **THEN** plus codes MUST open map-area context, direct identifiers MUST open
  chat/profile-appropriate contexts, and other non-reserved slugs MUST resolve
  as chat channel routes.

### Requirement: Relay and key behavior

Nostroots Web MUST support local keys, NIP-07 browser signing, relay settings,
NIP-42 authenticated relay reads/writes, and leak guards for secret key text.

#### Scenario: Native-app private-key scalar

- **GIVEN** the native iOS companion generates or imports a 32-byte private key
- **WHEN** it accepts the key for use or NIP-19 encoding
- **THEN** the value MUST be a valid secp256k1 scalar greater than zero and
  lower than the curve order.

#### Scenario: Recovery phrase derivation

- **GIVEN** a user imports a valid BIP-39 recovery phrase in Nostroots Web or
  its native iOS companion
- **WHEN** the client derives the private key
- **THEN** it MUST use the NIP-06 path `m/44'/1237'/0'/0/0`.

#### Scenario: Default relays

- **GIVEN** a user has no custom relay settings
- **WHEN** Nostroots Web initializes relay settings
- **THEN** it SHOULD include `wss://nip42.trustroots.org`,
  `wss://relay.trustroots.org`, and `wss://relay.nomadwiki.org`.

#### Scenario: Private key leak guard

- **GIVEN** a user tries to place `nsec` or private-key-like material in a note
  or message
- **WHEN** the app validates the content
- **THEN** it MUST prevent accidental publication of the secret.

### Requirement: Web experiments and examples

Vibe Web MUST keep active experimental pages separate from the current `/web/`
app while allowing them to share Vibe protocol conventions. Retired experiment
paths MAY remain as compatibility redirects to a canonical application.

#### Scenario: Nostrail web experiment

- **GIVEN** a user opens `/nostrail/`
- **WHEN** they use the foreground-only location-sharing prototype
- **THEN** it MUST rely on browser-provided signing/encryption and must not
  claim native background behavior.
- **AND** it MUST generate session IDs using browser cryptographic randomness
  before starting a sharing session.

#### Scenario: Retired Nostroots Map path

- **GIVEN** a user opens `/nostroots-map/`
- **WHEN** the compatibility page initializes
- **THEN** it MUST redirect to the canonical Map view in `/web/`
- **AND** it MUST NOT initialize a separate map, relay subscription, signer,
  settings, or note-publishing runtime.

#### Scenario: Examples

- **GIVEN** a user opens `/examples/`
- **WHEN** examples are listed or launched
- **THEN** each example MUST remain optional demo/fork material rather than a
  required current app surface.

#### Scenario: Rideshares hitchhiking example

- **GIVEN** a user opens `/examples/rideshares/`
- **WHEN** they browse or search journeys
- **THEN** the page MUST show active kind `30402` hitchhiking requests and lift
  offers without requiring a signer
- **AND** it MUST read compatible legacy `rideshare` and `travel-partner` events
  while treating the latest event for an author and `d` identifier as current
- **AND** route discovery MUST support broad origin, destination, and departure
  date matching in list and approximate-area map views
- **AND** a hitchhiking post MUST let its author look for a driver, a
  co-hitchhiker, or both, while legacy `travel-partner` posts MUST remain
  discoverable as co-hitchhiker searches
- **AND** the page MUST use the shared Nostroots header and shared NIP-07/NIP-05
  identity-status behavior used by other Vibe Web applications
- **AND** publishing and cancellation MUST require a NIP-07 browser signer and
  MUST NOT ask the user to paste an `nsec`
- **AND** newly published journeys MUST contain only broad public area geohashes,
  MUST NOT contain precise origin or destination coordinates, and MUST expire
  after the departure window
- **AND** verified `*@trustroots.org` NIP-05 identities MUST be distinguished
  from unverified Nostr identities
- **AND** traveller rows with a verified Trustroots identity MUST show the full
  `username@trustroots.org` NIP-05 and link it to
  `https://www.trustroots.org/profile/<username>`
- **AND** private contact MUST hand off to a Nostroots Web direct-message route.

#### Scenario: Radiostr social radio example

- **GIVEN** a user opens `/examples/radiostr/`
- **WHEN** they browse stations, chat, or the listening-now panel
- **THEN** the page MUST work read-only without a signer for listening and
  reading the `#radiostr` room
- **AND** posting chat MUST require NIP-07 with a verified Trustroots NIP-05
  (`*@trustroots.org`)
- **AND** posting now-playing notes MUST require NIP-07
- **AND** chat authors MUST be shown by Trustroots NIP-05 when known; messages
  from authors without a Trustroots NIP-05 MUST NOT appear in the chat log
- **AND** starred stations MUST sync via kind `1` favorite notes when NIP-07 is
  available, with `localStorage` as cache when unsigned
- **AND** the listening-now panel MUST appear below starred stations and above
  the remaining channel groups
- **AND** links that leave Radiostr, including listening-now profile links,
  MUST open in a separate tab so the player remains available
- **AND** browsers with Media Session support MUST expose the selected station
  name, catalog group, location hashtag when known, Radiostr hash route, and
  station artwork to system Now Playing controls—including Apple system
  controls and Chrome for Android media notifications—with play, pause,
  previous-station, and next-station actions
- **AND** a known location MUST render first in the station's descriptive
  metadata as a hashtag, such as `#berlin · flux · electronic`
- **AND** applying the station hash route MUST NOT reload a station that is
  already selected
- **AND** system artwork MUST include a PNG fallback for clients that cannot
  render a station's preferred image format
- **AND** the document and audio titles MUST track the selected station as
  fallback metadata for clients with partial Media Session support
- **AND** inside Nostroots iOS, Radiostr MUST mirror that metadata and playback
  state through the native Now Playing bridge and accept native play, pause,
  stop, previous-station, and next-station commands.

### Requirement: Vibe Web testing guidance

Vibe Web tests MUST focus on high-value behavior and use Docker-first commands
for consistent local and CI feedback.

#### Scenario: Critical-path change

- **GIVEN** a change touches key handling, protocol behavior, routing, or other
  covered critical paths
- **WHEN** the change is prepared for merge
- **THEN** the contributor SHOULD run `make test-fast` or a narrower relevant
  test command from `vibe/web`.

### Requirement: Homepage remote signer

The homepage MUST offer NIP-46 signing for map notes, conversations and relay authentication.

#### Scenario: Connect with or without a camera

- **WHEN** a member creates a connection link
- **THEN** the homepage MUST present the same nostrconnect URI as a locally rendered QR code, an app link and copyable text
- **AND** accept pairing only after the signer returns the pairing secret.
- **WHEN** a member pastes a bunker URI
- **THEN** the homepage MUST contact the signer on the supplied relays and request the member's public key.
- **WHEN** the member disconnects or reloads
- **THEN** the homepage MUST discard the page's client signing session.

### Requirement: Homepage map, chat and directory

The homepage MUST open directly on its map, conversations and app directory.
The map MUST refresh recent events automatically and show a compact linked OpenStreetMap credit.
Community app entries SHOULD have decorative icons alongside their names.

#### Scenario: Self-hosted homepage assets

- **WHEN** a visitor opens the homepage, scrolls through the directory or connects a remote signer
- **THEN** the directory icons, Leaflet assets and Nostr libraries MUST load from the site's own origin.
- **AND** directory links MUST still open their original destinations.
- **AND** the map MAY request tiles directly from OpenStreetMap.

#### Scenario: A traveler opens a member profile

- **WHEN** a map profile or chat author has a Trustroots username in the event or associated profile
- **THEN** the homepage MUST link that username to `https://trustroots.org/profile/{username}`.
- **WHEN** a chat author has no known Trustroots username
- **THEN** the message MUST show a compact author label and timestamp.
