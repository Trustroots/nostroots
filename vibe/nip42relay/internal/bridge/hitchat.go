package bridge

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/nbd-wtf/go-nostr"
)

const hitchatCursor = "hitchat.outbound_until"
const hitchatPageSize = 100

func hitchatFilter(start, end nostr.Timestamp) nostr.Filter {
	return nostr.Filter{Kinds: []int{1}, Since: &start, Until: &end, Limit: hitchatPageSize,
		Tags: nostr.TagMap{"t": {"trustroots-circle-hitchhikers"}, "l": {HitchatRoomAlias}}}
}

func optedIntoHitchat(event nostr.Event, bridgeKey string, now time.Time) bool {
	if event.PubKey == bridgeKey || strings.TrimSpace(event.Content) == "" || event.ID != event.GetID() ||
		!hitchatFilter(nostr.Timestamp(now.Add(-28*24*time.Hour).Unix()), nostr.Timestamp(now.Unix())).Matches(&event) {
		return false
	}
	var destination bool
	for _, tag := range event.Tags {
		if len(tag) == 3 && tag[0] == "l" && tag[1] == HitchatRoomAlias && tag[2] == "org.trustroots:bridge-to" {
			destination = true
		}
		if len(tag) >= 1 && tag[0] == "expiration" {
			if len(tag) != 2 {
				return false
			}
			deadline, err := strconv.ParseInt(tag[1], 10, 64)
			if err != nil || deadline <= now.Unix() {
				return false
			}
		}
	}
	if !destination {
		return false
	}
	valid, err := event.CheckSignature()
	return err == nil && valid
}

// Pull a complete time window. A full relay page may omit older events;
// narrow the window before advancing the durable cursor.
func (s *Service) relayToHitchat(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	now := time.Now()
	start := now.Add(-28 * 24 * time.Hour).Unix()
	until := now.Unix() - 1
	value, ok, err := s.state.GetKV(ctx, hitchatCursor)
	if err != nil {
		return err
	}
	if ok {
		last, err := strconv.ParseInt(value, 10, 64)
		if err != nil {
			return err
		}
		// Recheck recently signed notes which arrived at the relay late.
		start = max(start, last-120)
	}
	key, err := nostr.GetPublicKey(s.cfg.NostrSecretHex)
	if err != nil {
		return err
	}
	for start <= until {
		end := until
		var events []nostr.Event
		for {
			events, err = s.publisher.readHitchat(ctx, hitchatFilter(nostr.Timestamp(start), nostr.Timestamp(end)))
			if err != nil {
				return err
			}
			if len(events) < hitchatPageSize {
				break
			}
			if start == end {
				return fmt.Errorf("Hitchat relay page saturated at %d", start)
			}
			end = start + (end-start)/2
		}
		sort.Slice(events, func(i, j int) bool {
			if events[i].CreatedAt == events[j].CreatedAt {
				return events[i].ID < events[j].ID
			}
			return events[i].CreatedAt < events[j].CreatedAt
		})
		for _, event := range events {
			if optedIntoHitchat(event, key, time.Now()) {
				if err := s.deliverHitchat(ctx, event); err != nil {
					return err
				}
			}
		}
		if err := s.state.SetKV(ctx, hitchatCursor, strconv.FormatInt(end, 10)); err != nil {
			return err
		}
		start = end + 1
	}
	return nil
}

func (s *Service) deliverHitchat(ctx context.Context, event nostr.Event) error {
	key := "hitchat.sent." + event.ID
	if _, sent, err := s.state.GetKV(ctx, key); err != nil || sent {
		return err
	}
	matrixID, err := s.writer.sendHitchat(ctx, s.matrixRoomID, event, s.hitchatAuthor(ctx, event))
	if err != nil {
		return err
	}
	if err := s.state.MarkMatrixEvents(ctx, s.matrixRoomID, []string{matrixID}); err != nil {
		return err
	}
	return s.state.SetKV(ctx, key, matrixID)
}

func (p *NostrPublisher) readHitchat(ctx context.Context, filter nostr.Filter) ([]nostr.Event, error) {
	conn, err := p.connectAndAuthenticate(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	conn.SetReadLimit(1 << 20)
	deadline, _ := ctx.Deadline()
	if err := conn.SetReadDeadline(deadline); err != nil {
		return nil, err
	}
	const sub = "hitchat"
	if err := conn.WriteJSON([]any{"REQ", sub, filter}); err != nil {
		return nil, err
	}
	var events []nostr.Event
	for {
		var frame []json.RawMessage
		if err := conn.ReadJSON(&frame); err != nil {
			return nil, err
		}
		var verb, id string
		if len(frame) < 2 || json.Unmarshal(frame[0], &verb) != nil || json.Unmarshal(frame[1], &id) != nil || id != sub {
			continue
		}
		switch verb {
		case "EOSE":
			return events, nil
		case "CLOSED":
			return nil, fmt.Errorf("relay closed Hitchat subscription before EOSE")
		case "EVENT":
			var event nostr.Event
			if len(frame) == 3 && json.Unmarshal(frame[2], &event) == nil && filter.Matches(&event) {
				events = append(events, event)
				if len(events) == filter.Limit {
					return events, nil
				}
			}
		}
	}
}
