# nostr-tools 2.25.2

`nostr.bundle.js` is the published browser bundle. It exposes `window.NostrTools` but omits NIP-46. The homepage imports `nip46.js` on demand to reuse the same bundle for signing, encryption and relay access.

To refresh `nip46.js`, take [the matching upstream TypeScript source](https://github.com/nbd-wtf/nostr-tools/blob/v2.25.2/nip46.ts), remove the type annotations and declarations, and replace the imports with the bindings at the top of `nip46.js`. Check those bindings against the new browser exports. Run both connection flows in [the remote signer tests](../../tests/e2e/remote-signer.spec.js) after an update.
