import { ACCEPTED_KINDS } from "@trustroots/nr-common";
import type { StrfryLine } from "./parseLines.ts";

// Public key of the Squatbridge GitHub environment's SQUATBRIDGE_NPUB.
// strfry verifies the event signature before invoking its write policy.
const SQUATBRIDGE_PUBKEY =
  "2bc711adfff0117a1bc3c234c1681d5bdabcb9582b06a664b555c4912cfbcb36";

export function whitelistKinds({ event }: StrfryLine) {
  if (event.kind === 31922 || event.kind === 31923) {
    return event.pubkey === SQUATBRIDGE_PUBKEY;
  }

  return ACCEPTED_KINDS.some((kind) => kind === event.kind);
}
