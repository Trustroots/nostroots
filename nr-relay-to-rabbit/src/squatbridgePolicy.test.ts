import { nip19 } from "nostr-tools";
import { parseJsonLine } from "./parseLines.ts";
import { whitelistKinds } from "./whitelistKinds.ts";

const identity = nip19.decode(
  "npub190r3rt0l7qgh5x7rcg6vz6qat0dtew2c9vr2ve942hzfzt8mevmq7k0hdq",
);
if (identity.type !== "npub") throw new Error("Expected bridge npub");
const bridge = identity.data;
const other = "a".repeat(64);

function accepted(kind: number, pubkey: string) {
  // This is the envelope delivered by strfry after signature verification.
  const line = parseJsonLine(JSON.stringify({
    type: "new",
    receivedAt: 1800000000,
    sourceType: "IP4",
    sourceInfo: "127.0.0.1",
    event: {
      id: "1".repeat(64),
      sig: "0".repeat(128),
      kind,
      pubkey,
      created_at: 1800000000,
      content: "Public Radar listing",
      tags: [
        ["d", "radar:fixture"],
        ["title", "Workshop"],
        ["start", kind === 31922 ? "2027-01-01" : "1800000000"],
        ["g", "u33dc"],
        ["location", "52.5,13.4"],
        ["l", "cyclists", "trustroots-circle"],
      ],
    },
  }));
  if (!line) throw new Error("Relay rejected the input envelope");
  return whitelistKinds(line);
}

Deno.test("admits both Radar calendar kinds only for the bridge signer", () => {
  for (const kind of [31922, 31923]) {
    if (!accepted(kind, bridge)) throw new Error("Bridge calendar rejected");
    if (accepted(kind, other)) throw new Error("Unrelated calendar accepted");
  }
});

Deno.test("preserves general profile and deletion rules and limits the bridge exception", () => {
  for (const key of [bridge, other]) {
    for (const kind of [0, 5]) {
      if (!accepted(kind, key)) {
        throw new Error("Previously allowed kind rejected");
      }
    }
    for (const kind of [1, 31924, 31925]) {
      if (accepted(kind, key)) throw new Error("Unlisted kind accepted");
    }
  }
});
