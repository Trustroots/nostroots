package bridge

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/nbd-wtf/go-nostr"
	"github.com/trustroots/nostroots/vibe/nip42relay/internal/nip05"
)

const (
	kvGitHubLastPollAt = "github.last_poll_at"
	kvMatrixSince      = "matrix.sync_since"
)

type Service struct {
	hitchatAuthor func(context.Context, nostr.Event) string
	cfg           Config
	state         *StateStore
	github        *GitHubClient
	writer        *MatrixClient
	matrix        *MatrixClient
	publisher     *NostrPublisher

	matrixAlias    string
	matrixSinceKey string
	matrixRoomID   string
	matrixSelfID   string

	healthMu        sync.RWMutex
	lastGitHubRun   time.Time
	lastGitHubError string
	lastMatrixRun   time.Time
	lastMatrixError string
}

func NewService(cfg Config) (*Service, error) {
	state, err := OpenState(cfg.StatePath)
	if err != nil {
		return nil, err
	}

	s := &Service{
		cfg:            cfg,
		matrixAlias:    MatrixRoomAlias,
		matrixSinceKey: kvMatrixSince,
		state:          state,
		github:         NewGitHubClient(cfg.GitHubToken),
		publisher:      NewNostrPublisher(cfg.TargetRelayURL, cfg.AuthRelayURL, cfg.NostrSecretHex),
	}
	if cfg.Hitchat {
		if cfg.MatrixWriteToken != "" {
			s.writer = NewMatrixClient(cfg.MatrixHomeserver, cfg.MatrixWriteToken)
			resolver := hitchatAuthors{profiles: s.publisher, directory: nip05.Client{BaseURL: "https://www.trustroots.org/.well-known/nostr.json"}}
			s.hitchatAuthor = resolver.username
		}
		s.matrixAlias = HitchatRoomAlias
		s.matrixSinceKey = "hitchat.sync_since"
	}
	if cfg.MatrixAccessToken != "" {
		s.matrix = NewMatrixClient(cfg.MatrixHomeserver, cfg.MatrixAccessToken)
	}
	return s, nil
}

func (s *Service) Close() error {
	if s.state != nil {
		return s.state.Close()
	}
	return nil
}

func (s *Service) Run(ctx context.Context) error {
	defer s.Close()

	if err := s.preflight(ctx); err != nil {
		return err
	}

	healthServer := &http.Server{Addr: s.cfg.HealthListenAddr, Handler: s.healthMux()}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = healthServer.Shutdown(shutdownCtx)
	}()
	go func() {
		if err := healthServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Printf("nostr-ingestor health server error: %v", err)
		}
	}()

	if !s.cfg.Hitchat {
		s.runGitHubLoop(ctx)
	}
	s.runMatrixLoop(ctx)

	<-ctx.Done()
	return nil
}

func (s *Service) preflight(ctx context.Context) error {
	probeCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()

	if err := s.state.Ping(probeCtx); err != nil {
		return fmt.Errorf("state db preflight failed: %w", err)
	}
	if err := s.publisher.AuthProbe(probeCtx); err != nil {
		return fmt.Errorf("relay auth preflight failed: %w", err)
	}

	if s.matrix != nil {
		roomID, err := s.matrix.ResolveRoomID(probeCtx, s.matrixAlias)
		if err != nil {
			return fmt.Errorf("matrix room resolve failed: %w", err)
		}
		s.matrixRoomID = roomID

		selfID, err := s.matrix.WhoAmI(probeCtx)
		if err != nil {
			return fmt.Errorf("matrix whoami failed: %w", err)
		}
		s.matrixSelfID = selfID

		since, ok, err := s.state.GetKV(probeCtx, s.matrixSinceKey)
		if err != nil {
			return fmt.Errorf("matrix state read failed: %w", err)
		}
		if !ok || since == "" {
			result, err := s.matrix.SyncRoomMessages(probeCtx, s.matrixRoomID, "")
			if err != nil {
				return fmt.Errorf("matrix baseline sync failed: %w", err)
			}
			if s.cfg.Hitchat && !result.Joined {
				return fmt.Errorf("Matrix account must join %s before starting the bridge", s.matrixAlias)
			}
			if err := s.state.SetKV(probeCtx, s.matrixSinceKey, result.NextBatch); err != nil {
				return fmt.Errorf("matrix baseline token save failed: %w", err)
			}
		}
	} else {
		log.Printf("nostr-ingestor matrix source disabled: MATRIX_ACCESS_TOKEN not set")
	}

	if !s.cfg.Hitchat && s.cfg.GitHubToken == "" {
		log.Printf("nostr-ingestor github token not set: using unauthenticated GitHub API mode (lower rate limits)")
	}

	log.Printf("nostr-ingestor preflight complete: room=%s self=%s targetRelay=%s authRelayTag=%s", s.matrixRoomID, s.matrixSelfID, s.cfg.TargetRelayURL, s.cfg.AuthRelayURL)
	return nil
}

func (s *Service) runGitHubLoop(ctx context.Context) {
	go func() {
		s.runGitHubOnce(ctx)
		ticker := time.NewTicker(GithubInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.runGitHubOnce(ctx)
			}
		}
	}()
}

func (s *Service) runMatrixLoop(ctx context.Context) {
	if s.matrix == nil {
		return
	}
	go func() {
		run := func() {
			s.runMatrixOnce(ctx)
			if s.writer != nil {
				if err := s.relayToHitchat(ctx); err != nil {
					log.Printf("Hitchat outbound delivery failed: %v", err)
				}
			}
		}
		run()
		interval := MatrixInterval
		if s.cfg.Hitchat {
			interval = 15 * time.Second
		}
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				run()
			}
		}
	}()
}

func (s *Service) runGitHubOnce(ctx context.Context) {
	runAt := time.Now().UTC()
	runCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	since := runAt.Add(-GithubLookback)
	if raw, ok, err := s.state.GetKV(runCtx, kvGitHubLastPollAt); err == nil && ok && raw != "" {
		if parsed, err := time.Parse(time.RFC3339, raw); err == nil {
			since = parsed
		}
	}

	commits, err := s.github.ListCommits(runCtx, since)
	if err != nil {
		s.setGitHubStatus(runAt, err)
		log.Printf("nostr-ingestor github poll failed: %v", err)
		return
	}

	newCommits := make([]GitHubCommit, 0, len(commits))
	for _, c := range commits {
		seen, err := s.state.HasGitHubSHA(runCtx, GithubRepoOwner+"/"+GithubRepoName, GithubBranch, c.SHA)
		if err != nil {
			s.setGitHubStatus(runAt, err)
			log.Printf("nostr-ingestor github dedupe check failed: %v", err)
			return
		}
		if !seen {
			newCommits = append(newCommits, c)
		}
	}

	if len(newCommits) > 0 {
		note := FormatGitHubSummary(newCommits)
		if err := s.publisher.Publish(runCtx, note); err != nil {
			s.setGitHubStatus(runAt, err)
			log.Printf("nostr-ingestor github publish failed: %v", err)
			return
		}
		shas := make([]string, 0, len(newCommits))
		for _, c := range newCommits {
			shas = append(shas, c.SHA)
		}
		if err := s.state.MarkGitHubSHAs(runCtx, GithubRepoOwner+"/"+GithubRepoName, GithubBranch, shas); err != nil {
			s.setGitHubStatus(runAt, err)
			log.Printf("nostr-ingestor github state write failed: %v", err)
			return
		}
	}

	if err := s.state.SetKV(runCtx, kvGitHubLastPollAt, runAt.Format(time.RFC3339)); err != nil {
		s.setGitHubStatus(runAt, err)
		log.Printf("nostr-ingestor github last poll save failed: %v", err)
		return
	}

	s.setGitHubStatus(runAt, nil)
	if len(newCommits) > 0 {
		log.Printf("nostr-ingestor github: posted %d new commits", len(newCommits))
	}
}

func (s *Service) runMatrixOnce(ctx context.Context) {
	runAt := time.Now().UTC()
	runCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	since, ok, err := s.state.GetKV(runCtx, s.matrixSinceKey)
	if err != nil {
		s.setMatrixStatus(runAt, err)
		log.Printf("nostr-ingestor matrix read state failed: %v", err)
		return
	}
	if !ok {
		since = ""
	}

	var result MatrixSyncResult
	if s.cfg.Hitchat {
		result, err = s.matrix.hitchatPage(runCtx, s.matrixRoomID, since)
	} else {
		result, err = s.matrix.SyncRoomMessages(runCtx, s.matrixRoomID, since)
	}
	if err != nil {
		s.setMatrixStatus(runAt, err)
		log.Printf("nostr-ingestor matrix sync failed: %v", err)
		return
	}

	for _, msg := range result.Messages {
		if msg.Sender == s.matrixSelfID {
			continue
		}
		seen, err := s.state.HasMatrixEvent(runCtx, s.matrixRoomID, msg.EventID)
		if err != nil {
			s.setMatrixStatus(runAt, err)
			log.Printf("nostr-ingestor matrix dedupe check failed: %v", err)
			return
		}
		if seen {
			continue
		}

		if s.cfg.Hitchat {
			event, valid := hitchatEvent(msg, time.Now())
			if !valid {
				continue
			}
			err = s.publisher.publishEvent(runCtx, event)
		} else {
			err = s.publisher.Publish(runCtx, FormatMatrixNote(msg, s.matrixAlias))
		}
		if err != nil {
			s.setMatrixStatus(runAt, err)
			log.Printf("nostr-ingestor matrix publish failed: %v", err)
			return
		}
		if err := s.state.MarkMatrixEvents(runCtx, s.matrixRoomID, []string{msg.EventID}); err != nil {
			s.setMatrixStatus(runAt, err)
			log.Printf("nostr-ingestor matrix state write failed: %v", err)
			return
		}
	}

	if err := s.state.SetKV(runCtx, s.matrixSinceKey, result.NextBatch); err != nil {
		s.setMatrixStatus(runAt, err)
		log.Printf("nostr-ingestor matrix token save failed: %v", err)
		return
	}

	s.setMatrixStatus(runAt, nil)
}

func (s *Service) healthMux() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), time.Second)
		defer cancel()
		stateOK := s.state.Ping(ctx) == nil

		s.healthMu.RLock()
		lastGitHubRun := s.lastGitHubRun
		lastGitHubError := s.lastGitHubError
		lastMatrixRun := s.lastMatrixRun
		lastMatrixError := s.lastMatrixError
		s.healthMu.RUnlock()

		status := http.StatusOK
		if !stateOK {
			status = http.StatusServiceUnavailable
		}

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"state": map[string]any{
				"ok": stateOK,
			},
			"github": map[string]any{
				"last_run":   lastGitHubRun,
				"last_error": lastGitHubError,
			},
			"matrix": map[string]any{
				"last_run":   lastMatrixRun,
				"last_error": lastMatrixError,
			},
		})
	})
	return mux
}

func (s *Service) setGitHubStatus(t time.Time, err error) {
	s.healthMu.Lock()
	defer s.healthMu.Unlock()
	s.lastGitHubRun = t
	if err != nil {
		s.lastGitHubError = err.Error()
	} else {
		s.lastGitHubError = ""
	}
}

func (s *Service) setMatrixStatus(t time.Time, err error) {
	s.healthMu.Lock()
	defer s.healthMu.Unlock()
	s.lastMatrixRun = t
	if err != nil {
		s.lastMatrixError = err.Error()
	} else {
		s.lastMatrixError = ""
	}
}
