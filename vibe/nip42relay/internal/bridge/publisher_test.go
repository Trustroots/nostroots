package bridge

import (
	"strconv"
	"testing"
	"time"

	"github.com/trustroots/nostroots/vibe/nip42relay/internal/auth"
)

func TestBuildAuthEvent(t *testing.T) {
	e := buildAuthEvent("challenge-123", "ws://localhost:8042")
	if e.Kind != auth.EventKind {
		t.Fatalf("kind=%d want=%d", e.Kind, auth.EventKind)
	}
	relayTag := e.Tags.GetFirst([]string{"relay"})
	if relayTag == nil || relayTag.Value() != "ws://localhost:8042" {
		t.Fatalf("relay tag mismatch")
	}
	challengeTag := e.Tags.GetFirst([]string{"challenge"})
	if challengeTag == nil || challengeTag.Value() != "challenge-123" {
		t.Fatalf("challenge tag mismatch")
	}
}

func TestBuildChannelEvent(t *testing.T) {
	e := buildChannelEvent("hello")
	if e.Kind != 30397 {
		t.Fatalf("kind=%d want=30397", e.Kind)
	}
	if e.Content != "hello" {
		t.Fatalf("content mismatch")
	}
	if e.Tags.GetFirst([]string{"L"}) == nil || e.Tags.GetFirst([]string{"L"}).Value() != "trustroots-circle" {
		t.Fatalf("missing L tag")
	}
	lTag := e.Tags.GetFirst([]string{"l"})
	if lTag == nil || lTag.Value() != TargetChannelSlug {
		t.Fatalf("missing l tag channel slug")
	}
}

func TestHitchatEventKeepsSourceDeadlineOnRetry(t *testing.T) {
	created := time.Unix(1_800_000_000, 0)
	expiry := created.Add(28 * 24 * time.Hour)
	msg := MatrixMessage{TimestampMS: created.UnixMilli(), Body: "Ride found", EventID: "$source"}
	first, ok := hitchatEvent(msg, created)
	retry, valid := hitchatEvent(msg, expiry.Add(-time.Second))
	if !ok || !valid || first.GetID() != retry.GetID() || first.Kind != 1 || int64(first.CreatedAt) != created.Unix() {
		t.Fatal("expected a stable kind-1 event on retry")
	}
	if first.Tags.GetFirst([]string{"t"}).Value() != "trustroots-circle-hitchhikers" ||
		first.Tags.GetFirst([]string{"expiration"}).Value() != strconv.FormatInt(expiry.Unix(), 10) {
		t.Fatal("incorrect topic or source deadline")
	}
	if _, ok := hitchatEvent(msg, expiry); ok {
		t.Fatal("expired source message was accepted")
	}
}
