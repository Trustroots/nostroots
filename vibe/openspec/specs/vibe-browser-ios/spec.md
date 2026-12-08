# Nostroots iOS

## Purpose

The Nostroots Browser iOS app is deprecated. Feature development has ended. New member-facing work belongs in [Trustroots](https://github.com/Trustroots/trustroots).

Define current behavior for the native Nostroots iOS shell, including
WKWebView loading, native-backed NIP-07, local key storage, permissions,
settings, and native push bridging.

## Requirements

### Requirement: Native browser shell

Nostroots iOS MUST be a native SwiftUI app using `WKWebView` to load the
Nostroots web experience.

#### Scenario: Native header branding

- **GIVEN** the browser shell is visible
- **THEN** its header MUST show logo 67 without a separate home icon
- **AND** tapping logo 67 MUST load `https://nos.trustroots.org/`.

#### Scenario: Default web origin

- **GIVEN** the iOS browser app launches normally
- **WHEN** the web view is created
- **THEN** it MUST load `https://nos.trustroots.org/` by default.

#### Scenario: Fresh Nostroots web deployment

- **GIVEN** the app loads or reloads `https://nos.trustroots.org/`
- **WHEN** a previous web deployment is present in the local WebView cache
- **THEN** the request MUST revalidate cached content before using it
- **AND** arbitrary developer-mode sites MUST retain their normal cache policy.

#### Scenario: General web browsing

- **GIVEN** the iOS browser app has launched
- **WHEN** the user enters an HTTP(S) address or follows an HTTP(S) link
- **THEN** the app MUST load that site in the WKWebView, with an address bar
  available by default.

#### Scenario: Browser history

- **GIVEN** the current page has a previous in-app page in its history
- **THEN** the address bar MUST show an enabled Back button that returns to it
- **AND** it MUST be disabled when no previous page is available.

#### Scenario: New-window links

- **GIVEN** a webpage opens an HTTP(S) link with `target="_blank"` or
  `window.open`
- **THEN** Nostroots iOS MUST load the permitted URL in its existing web view
  rather than leaving the request without a visible destination.

#### Scenario: Hub in-app detection user agent

- **GIVEN** the WebView loads `https://nos.trustroots.org/`
- **WHEN** the web view is created
- **THEN** it MUST append `NostrootsBrowser/1.0 iOS-native` to the normal iOS
  Safari User-Agent so the hub can identify the native shell without changing
  a website's mobile layout.

#### Scenario: Native-backed NIP-07 provider

- **GIVEN** the loaded web app calls `window.nostr`
- **WHEN** the native bridge receives supported NIP-07 requests
- **THEN** the app MUST service them with the locally stored native key and
  native signing/encryption implementation.

### Requirement: Local key storage

The iOS browser app MUST store its own imported or generated key in this app's
private Keychain storage for v1. The browser MUST use Keychain for private keys
and recovery phrases on the simulator as well as on devices.

#### Scenario: Valid private-key scalar

- **GIVEN** the app generates or imports a 32-byte private key
- **WHEN** it accepts the key for storage or NIP-19 encoding
- **THEN** the value MUST be a valid secp256k1 scalar greater than zero and
  lower than the curve order.

#### Scenario: Recovery phrase derivation

- **GIVEN** the user imports a valid BIP-39 recovery phrase
- **WHEN** the app derives the private key
- **THEN** it MUST use the NIP-06 path `m/44'/1237'/0'/0/0`.

#### Scenario: Separate keychain item

- **GIVEN** `nr-app` already has a key in its private keychain storage
- **WHEN** Nostroots iOS starts
- **THEN** it MUST NOT assume it can read that private `nr-app` key.

#### Scenario: Future shared keychain

- **GIVEN** a future release shares keys with another app
- **WHEN** both apps need access to the same key
- **THEN** they MUST use a common Apple Developer Team, shared Keychain Access
  Group entitlement, and an explicit migration from any private item.

### Requirement: Permissions and settings

The iOS browser app MUST expose user-facing controls for native NIP-07
permissions, key status, and Vibe push notification state.

#### Scenario: Non-trusted origin NIP-07 access

- **GIVEN** a non-trusted origin requests NIP-07 key access
- **WHEN** the app has no remembered permission for that origin
- **THEN** the user MUST be prompted before the request is allowed.

#### Scenario: Settings review

- **GIVEN** an origin has used NIP-07 access
- **WHEN** the user opens settings
- **THEN** the app SHOULD let the user inspect and revoke remembered NIP-07
  permissions.

#### Scenario: Trusted site history

- **GIVEN** a trusted origin uses NIP-07 access
- **WHEN** the browser persists the origin for the settings list
- **THEN** it MUST store the trusted-site history in its private Keychain.

#### Scenario: Open a permitted origin

- **GIVEN** the user taps an origin in the NIP-07 access list
- **THEN** the app MUST close Settings and load that origin in its native
  browser view.

### Requirement: Native push bridge

The iOS browser app MUST bridge native APNs registration and notification taps
to the web/product context used by Vibe push notifications.

#### Scenario: Notification tap

- **GIVEN** a Vibe push notification includes a plus code
- **WHEN** the user taps the notification
- **THEN** the app SHOULD route the web/product context toward that plus-code
  area.

### Requirement: Native Radiostr Now Playing bridge

Nostroots iOS MUST promote active Radiostr playback from the trusted production
web page into the native iOS Now Playing system.

#### Scenario: Radiostr claims system Now Playing

- **GIVEN** the WebView is on `https://nos.trustroots.org/examples/radiostr/`
- **WHEN** Radiostr selects or plays a station
- **THEN** the native app MUST publish its station name, catalog group,
  Radiostr hash route, live-stream status, playback state, and artwork to iOS
  Now Playing
- **AND** it MUST declare background audio playback
- **AND** the CarPlay and system play, pause, stop, previous, and next commands
  MUST control the Radiostr web player
- **AND** the metadata bridge MUST leave WebKit's active audio session in place
  so publishing Now Playing state does not interrupt the stream.

#### Scenario: Untrusted or unrelated page

- **GIVEN** the WebView is not on the trusted production Radiostr page
- **WHEN** a page sends a native Now Playing message or navigation completes
- **THEN** Nostroots iOS MUST reject or clear the Radiostr Now Playing session
- **AND** it MUST disable its Radiostr remote-command handlers.
