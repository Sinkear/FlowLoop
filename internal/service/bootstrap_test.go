package service

import (
	"strings"
	"testing"
)

// The bootstrap script is what a human pipes into `sh` — a stray quote or a
// dropped variable turns a one-liner into a debugging session. These pin the
// two things that vary: the server URL and the (optional) worker token.
func TestBootstrapScriptEmbedsServerAndToken(t *testing.T) {
	out := BootstrapScript("http://10.0.0.5:47813", "s3cret")
	if !strings.Contains(out, "SERVER='http://10.0.0.5:47813'") {
		t.Fatalf("server URL not embedded verbatim:\n%s", out)
	}
	if strings.Count(out, "--token 's3cret'") != 2 {
		t.Fatalf("token must be on both the foreground and sidecar connect paths:\n%s", out)
	}
	if !strings.Contains(out, "/download/workloop") {
		t.Fatalf("script must pull the CLI from the daemon:\n%s", out)
	}
	if !strings.HasPrefix(out, "#!/bin/sh") {
		t.Fatalf("script must be runnable by sh:\n%s", out)
	}
}

func TestBootstrapScriptWithoutTokenOmitsFlag(t *testing.T) {
	out := BootstrapScript("http://127.0.0.1:47813", "")
	if strings.Contains(out, "--token") {
		t.Fatalf("loopback install must not carry a token flag:\n%s", out)
	}
}

func TestShellQuoteHandlesSingleQuotes(t *testing.T) {
	// A token containing a quote must not terminate the sh string early.
	if got := shellQuote("it's"); got != `'it'\''s'` {
		t.Fatalf("shellQuote = %s", got)
	}
}
