# nip42relay

`nip42relay` is a standalone NIP-42 auth gate for a Nostr relay. It accepts
public WebSocket clients, requires NIP-42 authentication before reads and
writes, checks that the authenticated pubkey is linked to a Trustroots username
via NIP-05, and then proxies allowed traffic to strfry.

## Run locally

```sh
docker compose up --build
```

The compose stack starts:

- `nip42relay` on `ws://localhost:8042`
- `nostr-ingestor` as a sidecar bridge service (GitHub + Matrix -> Nostr)
- `strfry` as an internal upstream on `ws://strfry:5542`
- `strfry-data`, a clean unseeded named volume that persists across restarts
- `nip42relay-data`, a named volume for the SQLite auth cache and bridge state

To reset the local strfry database:

```sh
docker compose down -v
```

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `LISTEN_ADDR` | `:8042` | HTTP/WebSocket listen address. |
| `PUBLIC_RELAY_URL` | `ws://localhost:8042` | Relay URL expected in NIP-42 auth events. |
| `UPSTREAM_RELAY_URL` | `ws://strfry:5542` | Private upstream relay URL. |
| `AUTH_CACHE_PATH` | `./auth-cache.db` | SQLite auth cache path. |
| `TRUSTROOTS_NIP05_BASE_URL` | `https://www.trustroots.org/.well-known/nostr.json` | NIP-05 endpoint. |
| `AUTH_CACHE_TTL` | `24h` | Successful authorization cache lifetime. |
| `AUTH_EVENT_MAX_AGE` | `10m` | Allowed timestamp skew for NIP-42 auth events. |

### nostr-ingestor minimal environment

`nostr-ingestor` requires:

- `NSEC` (`nsec1...`) - signing key used to publish bridge notes. The key must already satisfy the same Trustroots/NIP-05 checks enforced by `nip42relay`.

Optional:

- `GITHUB_TOKEN` (if unset, GitHub polling is disabled; for public repo polling this can be omitted, but rate limits are lower when unauthenticated)
- `MATRIX_ACCESS_TOKEN` (if unset, Matrix polling is disabled)
- `BRIDGE_STATE_PATH` (default `/data/bridge-state.db`)
- `BRIDGE_MATRIX_HOMESERVER` (default `https://matrix.org`)
- `BRIDGE_TARGET_RELAY_URL` (default `ws://nip42relay:8042`)

## Behavior

- The relay sends `["AUTH", "<challenge>"]` after a WebSocket connection opens.
- `REQ` and `EVENT` are rejected until the client sends a valid NIP-42 auth
  event.
- The auth event must be kind `22242`, signed by the pubkey, include the
  connection challenge, and include the configured public relay URL.
- The authenticated pubkey must have a profile event (kind `10390` or kind `0`)
  that declares a Trustroots username. The relay checks the configured upstream
  plus `wss://relay.trustroots.org` and `wss://relay.nomadwiki.org`. The
  username must resolve through Trustroots NIP-05 to the same pubkey.
- A kind `0` profile may declare `_@trustroots.org` for the domain identity.
  The relay verifies that pubkey through the NIP-05 lookup for `_`.
- Authenticated users may only publish events signed by their authenticated
  pubkey.

The upstream strfry relay should not be exposed publicly in production. Public
clients should connect only to `nip42relay`.

### Hitchat

The optional `hitchat-bridge` Compose service reads new text messages from
`#hitchat:hitchhiking.org` and publishes them to the Hitchhikers topic on
`wss://nip42.trustroots.org`. Set `HITCHAT_MATRIX_ACCESS_TOKEN` for a Matrix
account joined to the room, and `HITCHAT_NSEC` for a dedicated Trustroots-linked
bridge signer. Set `HITCHAT_MATRIX_HOMESERVER` if the account belongs to a
different homeserver. Start it with `docker compose --profile hitchat up -d --build hitchat-bridge`.

The first start begins at the current room position. Subsequent runs resume from
the hitchat-data volume. Readers see the bridge as the author. Each note links to
its source and requests expiration 28 days after the original message. The bridge
only forwards new text messages. Matrix redactions and edits do not update a
published note. Production relay deletion after expiry has not been verified.

For two-way delivery, supply a joined Matrix writer using
`HITCHAT_MATRIX_WRITE_ACCESS_TOKEN`. Production uses `@trustroots:hitchhiking.org` (Trustroots bridge) for both Matrix roles. On the Hitchat host, pass `--env-file ~/.config/hitchat-bridge/matrix.env` to `docker compose` and supply the Trustroots-linked Nostr signer separately. With a writer
configured, it forwards explicitly addressed Hitchhikers posts to the Matrix room.
Matrix receives the signed note ID as its transaction ID and the bridge records
the returned Matrix event ID in its state volume. Keep the writer device and
volume across restarts. Only the original text is delivered in each direction.
Forwarded text starts with `trustroots.org/profile/<username>` when the bridge verifies the author. Matrix renders the profile as a link. If verification is unavailable, the message carries the generic Nostroots label.
