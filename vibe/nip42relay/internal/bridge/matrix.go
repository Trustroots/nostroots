package bridge

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/nbd-wtf/go-nostr"
)

type MatrixClient struct {
	homeserver  string
	accessToken string
	http        *http.Client
}

type MatrixMessage struct {
	FromNostr   bool
	IsEdit      bool
	TimestampMS int64
	EventID     string
	Sender      string
	Body        string
	RoomID      string
}

type MatrixSyncResult struct {
	NextBatch string
	Joined    bool
	Messages  []MatrixMessage
}

func NewMatrixClient(homeserver, accessToken string) *MatrixClient {
	return &MatrixClient{
		homeserver:  strings.TrimRight(homeserver, "/"),
		accessToken: accessToken,
		http:        &http.Client{Timeout: 25 * time.Second},
	}
}

func (c *MatrixClient) ResolveRoomID(ctx context.Context, roomAlias string) (string, error) {
	path := "/_matrix/client/v3/directory/room/" + url.PathEscape(roomAlias)
	var resp struct {
		RoomID string `json:"room_id"`
	}
	if err := c.doJSON(ctx, http.MethodGet, path, &resp); err != nil {
		return "", err
	}
	if strings.TrimSpace(resp.RoomID) == "" {
		return "", fmt.Errorf("matrix room alias %s resolved to empty room_id", roomAlias)
	}
	return resp.RoomID, nil
}

func (c *MatrixClient) WhoAmI(ctx context.Context) (string, error) {
	var resp struct {
		UserID string `json:"user_id"`
	}
	if err := c.doJSON(ctx, http.MethodGet, "/_matrix/client/v3/account/whoami", &resp); err != nil {
		return "", err
	}
	if strings.TrimSpace(resp.UserID) == "" {
		return "", fmt.Errorf("matrix whoami returned empty user_id")
	}
	return resp.UserID, nil
}

type matrixTimelineEvent struct {
	TimestampMS int64  `json:"origin_server_ts"`
	EventID     string `json:"event_id"`
	Sender      string `json:"sender"`
	Type        string `json:"type"`
	Content     struct {
		Origin   json.RawMessage `json:"org.trustroots.nostr_event_id"`
		MsgType  string          `json:"msgtype"`
		Body     string          `json:"body"`
		Relation struct {
			Type string `json:"rel_type"`
		} `json:"m.relates_to"`
	} `json:"content"`
}

func (c *MatrixClient) SyncRoomMessages(ctx context.Context, roomID, since string) (MatrixSyncResult, error) {
	vals := url.Values{}
	vals.Set("timeout", "0")
	if since != "" {
		vals.Set("since", since)
	}
	path := "/_matrix/client/v3/sync"
	if encoded := vals.Encode(); encoded != "" {
		path += "?" + encoded
	}

	var resp struct {
		NextBatch string `json:"next_batch"`
		Rooms     struct {
			Join map[string]struct {
				Timeline struct {
					Events []matrixTimelineEvent `json:"events"`
				} `json:"timeline"`
			} `json:"join"`
		} `json:"rooms"`
	}

	if err := c.doJSON(ctx, http.MethodGet, path, &resp); err != nil {
		return MatrixSyncResult{}, err
	}
	if strings.TrimSpace(resp.NextBatch) == "" {
		return MatrixSyncResult{}, fmt.Errorf("matrix /sync returned empty next_batch")
	}

	out := MatrixSyncResult{NextBatch: resp.NextBatch}
	room, ok := resp.Rooms.Join[roomID]
	if !ok {
		return out, nil
	}
	out.Joined = true
	out.Messages = matrixTextMessages(roomID, room.Timeline.Events)
	return out, nil
}

// Read forward from the initial sync position, keeping a durable cursor for each page.
func (c *MatrixClient) hitchatPage(ctx context.Context, roomID, from string) (MatrixSyncResult, error) {
	query := url.Values{"from": {from}, "dir": {"f"}, "limit": {"100"}}
	path := "/_matrix/client/v3/rooms/" + url.PathEscape(roomID) + "/messages?" + query.Encode()
	var page struct {
		End   string                `json:"end"`
		Chunk []matrixTimelineEvent `json:"chunk"`
	}
	if err := c.doJSON(ctx, http.MethodGet, path, &page); err != nil {
		return MatrixSyncResult{}, err
	}
	if page.End == "" {
		page.End = from
	}
	return MatrixSyncResult{NextBatch: page.End, Messages: matrixTextMessages(roomID, page.Chunk)}, nil
}

func matrixTextMessages(roomID string, events []matrixTimelineEvent) []MatrixMessage {
	var messages []MatrixMessage
	for _, ev := range events {
		if ev.Type != "m.room.message" {
			continue
		}
		if ev.Content.MsgType != "m.text" {
			continue
		}
		body := strings.TrimSpace(ev.Content.Body)
		if body == "" || strings.TrimSpace(ev.EventID) == "" {
			continue
		}
		messages = append(messages, MatrixMessage{
			EventID:     ev.EventID,
			TimestampMS: ev.TimestampMS,
			FromNostr:   len(ev.Content.Origin) > 0,
			IsEdit:      ev.Content.Relation.Type == "m.replace",
			Sender:      strings.TrimSpace(ev.Sender),
			Body:        body,
			RoomID:      roomID,
		})
	}
	return messages
}

func hitchatEvent(msg MatrixMessage, now time.Time) (nostr.Event, bool) {
	created := time.UnixMilli(msg.TimestampMS)
	expires := created.Add(28 * 24 * time.Hour).Unix()
	if msg.FromNostr || msg.IsEdit || msg.TimestampMS <= 0 || created.After(now.Add(time.Minute)) || expires <= now.Unix() {
		return nostr.Event{}, false
	}
	return nostr.Event{
		Kind: 1, CreatedAt: nostr.Timestamp(created.Unix()),
		Content: "Hitchat · " + msg.Body,
		Tags: nostr.Tags{
			{"t", "trustroots-circle-hitchhikers"},
			{"r", "https://matrix.to/#/" + HitchatRoomAlias + "/" + msg.EventID},
			{"expiration", strconv.FormatInt(expires, 10)},
		},
	}, true
}

func FormatMatrixNote(msg MatrixMessage, roomAlias string) string {
	permalink := fmt.Sprintf("https://matrix.to/#/%s/%s", roomAlias, msg.EventID)
	return fmt.Sprintf("[matrix] %s: %s\n%s", msg.Sender, msg.Body, permalink)
}

func (c *MatrixClient) doJSON(ctx context.Context, method, path string, out any) error {
	return c.request(ctx, method, path, nil, out)
}

func (c *MatrixClient) request(ctx context.Context, method, path string, body io.Reader, out any) error {
	url := c.homeserver + path
	req, err := http.NewRequestWithContext(ctx, method, url, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.accessToken)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var er struct {
			Error string `json:"error"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&er)
		if strings.TrimSpace(er.Error) != "" {
			return fmt.Errorf("matrix API %s %s failed: %s (%s)", method, path, resp.Status, er.Error)
		}
		return fmt.Errorf("matrix API %s %s failed: %s", method, path, resp.Status)
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

func (c *MatrixClient) sendHitchat(ctx context.Context, room string, event nostr.Event, username string) (string, error) {
	content := map[string]string{
		"msgtype": "m.text", "body": "Nostroots · " + event.Content, "org.trustroots.nostr_event_id": event.ID,
	}
	if username != "" {
		profile := "trustroots.org/profile/" + username
		content["body"] = profile + "\n" + event.Content
		content["format"] = "org.matrix.custom.html"
		content["formatted_body"] = `<a href="https://` + profile + `">` + profile + `</a><br>` + strings.ReplaceAll(html.EscapeString(event.Content), "\n", "<br>")
	}
	body, err := json.Marshal(content)
	if err != nil {
		return "", err
	}
	path := "/_matrix/client/v3/rooms/" + url.PathEscape(room) + "/send/m.room.message/" + event.ID
	var result struct {
		EventID string `json:"event_id"`
	}
	if err := c.request(ctx, http.MethodPut, path, bytes.NewReader(body), &result); err != nil {
		return "", err
	}
	if result.EventID == "" {
		return "", fmt.Errorf("Matrix send returned no event ID")
	}
	return result.EventID, nil
}
