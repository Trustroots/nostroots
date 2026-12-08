# Vibe

`vibe/` contains the Nostroots web/browser stack that can move independently of
the main `nr-app`, `nr-common`, and `nr-notification-daemon` stack.

- `web/` - Nostroots Web (deprecated).
- `browser/` - Nostroots Browser for iOS and the desktop extension (both deprecated).
- `nip42relay/` - Vibe NIP-42 relay and Trustroots import tooling.
- `push-notification-daemon/` - Vibe APNs daemon for Nostroots Browser (deprecated).
- `docs/` - Vibe documentation moved from the web/browser prototypes.
- `openspec/` - Vibe-scoped OpenSpec baseline specs and backlog changes.

Feature development for the deprecated components has ended. New member-facing work belongs in [Trustroots](https://github.com/Trustroots/trustroots).

Durable Vibe behavior is captured in [`openspec/project.md`](openspec/project.md)
and [`openspec/specs/`](openspec/specs/). Narrative docs remain in
[`docs/`](docs/), with a local index at [`docs/README.md`](docs/README.md).
