package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/trustroots/nostroots/vibe/nip42relay/internal/bridge"
)

func main() {
	cfg, err := bridge.LoadConfigFromEnv()
	if err != nil {
		var missing *bridge.MissingEnvError
		if errors.As(err, &missing) {
			fmt.Fprintln(os.Stderr, err.Error())
			os.Exit(1)
		}
		log.Fatal(err)
	}

	if len(os.Args) > 1 {
		if len(os.Args) != 2 || os.Args[1] != "hitchat" {
			log.Fatal("usage: nostr-ingestor [hitchat]")
		}
		cfg.Hitchat = true
		if cfg.MatrixAccessToken == "" {
			log.Fatal("Hitchat requires MATRIX_ACCESS_TOKEN")
		}
	}

	svc, err := bridge.NewService(cfg)
	if err != nil {
		log.Fatal(err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	log.Printf("nostr-ingestor starting: hitchat=%t targetRelay=%s", cfg.Hitchat, cfg.TargetRelayURL)
	if err := svc.Run(ctx); err != nil {
		log.Fatal(err)
	}
	log.Printf("nostr-ingestor stopped")
}
