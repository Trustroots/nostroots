package bridge

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/nbd-wtf/go-nostr"
	"github.com/trustroots/nostroots/vibe/nip42relay/internal/nip05"
)

func TestHitchatRequiresSignedDestination(t *testing.T) {
	key := nostr.GeneratePrivateKey()
	pub, _ := nostr.GetPublicKey(key)
	now := time.Now()
	topic := nostr.Tag{"t", "trustroots-circle-hitchhikers"}
	destination := nostr.Tag{"l", HitchatRoomAlias, "org.trustroots:bridge-to"}
	for _, tc := range []struct {
		name string
		tags nostr.Tags
		want bool
	}{
		{"opted in", nostr.Tags{topic, destination}, true},
		{"ordinary circle message", nostr.Tags{topic}, false},
		{"other room", nostr.Tags{destination}, false},
		{"unrelated label", nostr.Tags{topic, {"l", HitchatRoomAlias, "other"}}, false},
		{"expired", nostr.Tags{topic, destination, {"expiration", strconv.FormatInt(now.Unix(), 10)}}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := nostr.Event{Kind: 1, CreatedAt: nostr.Timestamp(now.Unix()), Tags: tc.tags, Content: "Hello"}
			if err := e.Sign(key); err != nil {
				t.Fatal(err)
			}
			if optedIntoHitchat(e, "", now) != tc.want || optedIntoHitchat(e, pub, now) {
				t.Fatal("incorrect forwarding decision")
			}
			e.Sig = ""
			if optedIntoHitchat(e, "", now) {
				t.Fatal("accepted unsigned event")
			}
		})
	}
}

func TestHitchatRetriesAndSuppressesEcho(t *testing.T) {
	e := nostr.Event{Kind: 1, CreatedAt: nostr.Now(), Content: "On the road"}
	if err := e.Sign(nostr.GeneratePrivateKey()); err != nil {
		t.Fatal(err)
	}
	const matrixID = "$sent"
	const room = "!hitch:example.org"
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "PUT" || r.URL.Path != "/_matrix/client/v3/rooms/"+room+"/send/m.room.message/"+e.ID {
			t.Errorf("unexpected send %s %s", r.Method, r.URL.Path)
		}
		var content map[string]string
		if err := json.NewDecoder(r.Body).Decode(&content); err != nil {
			t.Error(err)
		}
		if content["body"] != "trustroots.org/profile/alice\nOn the road" || content["formatted_body"] != `<a href="https://trustroots.org/profile/alice">trustroots.org/profile/alice</a><br>On the road` {
			t.Error("incorrect profile attribution")
		}
		if content["org.trustroots.nostr_event_id"] != e.ID {
			t.Error("missing origin")
		}
		// The timeline can see the write before the HTTP response or local commit.
		raw, _ := json.Marshal(map[string]any{"event_id": matrixID, "type": "m.room.message", "origin_server_ts": time.Now().UnixMilli(), "content": content})
		var entry matrixTimelineEvent
		if err := json.Unmarshal(raw, &entry); err != nil {
			t.Error(err)
		}
		msgs := matrixTextMessages(room, []matrixTimelineEvent{entry})
		if len(msgs) != 1 {
			t.Error("missing timeline event")
		} else if _, ok := hitchatEvent(msgs[0], time.Now()); ok {
			t.Error("would echo Matrix send")
		}
		calls++
		if calls == 1 {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"event_id": matrixID})
	}))
	defer server.Close()
	state, err := OpenState(filepath.Join(t.TempDir(), "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer state.Close()
	s := Service{hitchatAuthor: func(context.Context, nostr.Event) string { return "alice" }, state: state, writer: NewMatrixClient(server.URL, "test"), matrixRoomID: room}
	ctx := context.Background()
	if err := s.deliverHitchat(ctx, e); err == nil {
		t.Fatal("expected transient failure")
	}
	for range 2 {
		if err := s.deliverHitchat(ctx, e); err != nil {
			t.Fatal(err)
		}
	}
	if seen, err := state.HasMatrixEvent(ctx, room, matrixID); err != nil || !seen || calls != 2 {
		t.Fatalf("seen=%t calls=%d err=%v", seen, calls, err)
	}
}

func TestHitchatTrustrootsAuthor(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"names": map[string]string{"_": "website", "alice": "member"}})
	}))
	defer server.Close()
	a := hitchatAuthors{directory: nip05.Client{BaseURL: server.URL}}
	for _, tc := range []struct {
		key  string
		tags nostr.Tags
		want string
	}{
		{"website", nostr.Tags{{"trustroots_username", "bob"}}, "bob"},
		{"member", nostr.Tags{{"trustroots_username", "bob"}, {"l", "Alice", "org.trustroots:username"}}, "alice"},
		{"website", nostr.Tags{{"trustroots_username", "../fake"}, {"trustroots_username", "alice"}}, "alice"},
	} {
		got := a.username(context.Background(), nostr.Event{PubKey: tc.key, Tags: tc.tags})
		if got != tc.want {
			t.Errorf("got %q, want %q", got, tc.want)
		}
	}
}
