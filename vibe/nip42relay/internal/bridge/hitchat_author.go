package bridge

import (
	"context"
	"regexp"
	"strings"
	"time"

	"github.com/nbd-wtf/go-nostr"
	"github.com/trustroots/nostroots/vibe/nip42relay/internal/nip05"
	"github.com/trustroots/nostroots/vibe/nip42relay/internal/relay"
)

type hitchatAuthors struct {
	profiles  *NostrPublisher
	directory nip05.Client
}

var profileName = regexp.MustCompile(`^[a-z0-9_.-]+$`)

func safeProfileName(value string) string {
	name := strings.ToLower(strings.TrimSpace(value))
	if !profileName.MatchString(name) || name == "_" || name == "." || name == ".." {
		return ""
	}
	return name
}

func (a hitchatAuthors) username(ctx context.Context, event nostr.Event) string {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	for _, tag := range event.Tags {
		if len(tag) < 2 {
			continue
		}
		name := safeProfileName(tag[1])
		if name == "" {
			continue
		}
		switch tag[0] {
		case "trustroots_username":
			// Only the Trustroots website signer can attest a different member's name.
			if a.directory.Verify(ctx, "_", event.PubKey) == nil {
				return name
			}
		case "trustroots", "l":
			if tag[0] == "l" && (len(tag) < 3 || tag[2] != relay.TrustrootsUsernameLabelNamespace) {
				continue
			}
			if a.directory.Verify(ctx, name, event.PubKey) == nil {
				return name
			}
		}
	}
	// The signer may have published their profile only to the members relay.
	filter := nostr.Filter{Kinds: []int{0, relay.TrustrootsProfileKind}, Authors: []string{event.PubKey}, Limit: 2}
	profiles, err := a.profiles.readHitchat(ctx, filter)
	if err == nil {
		for _, p := range profiles {
			name, _ := relay.TrustrootsUsernameFromEvent(p)
			if name = safeProfileName(name); name != "" && a.directory.Verify(ctx, name, event.PubKey) == nil {
				return name
			}
		}
	}
	name, err := (relay.Upstream{}).FindTrustrootsUsername(ctx, event.PubKey)
	if name = safeProfileName(name); err == nil && name != "" && a.directory.Verify(ctx, name, event.PubKey) == nil {
		return name
	}
	return ""
}
