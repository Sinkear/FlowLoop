package acpbackend

import (
	"testing"
	"time"

	"github.com/Sinkear/workloop/internal/proto"
)

// TestEventForwarderWakesAndCloses pins the event-driven contract: a pushed
// event reaches the consumer without any ticker, close() drains the queue and
// closes the events channel exactly once, and a push after close is dropped
// instead of panicking on a closed queue/channel.
func TestEventForwarderWakesAndCloses(t *testing.T) {
	events := make(chan proto.Event, 8)
	f := newEventForwarder(events)
	done := make(chan struct{})
	go func() {
		f.pump()
		close(done)
	}()

	f.push(proto.Event{Type: proto.EventMessage, Text: "one"})
	f.push(proto.Event{Type: proto.EventThought, Text: "two"})

	for _, want := range []string{"one", "two"} {
		select {
		case ev := <-events:
			if ev.Text != want {
				t.Fatalf("event text = %q, want %q", ev.Text, want)
			}
		case <-time.After(2 * time.Second):
			t.Fatalf("event %q was not forwarded", want)
		}
	}

	f.close()
	// Pump drains and closes events, then exits.
	select {
	case _, ok := <-events:
		if ok {
			t.Fatal("events channel yielded an event after the queue was drained")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("events channel was not closed after forwarder close")
	}
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("pump did not exit after close")
	}

	// Post-close push is a no-op (the ACP callback can race the close).
	f.push(proto.Event{Type: proto.EventMessage, Text: "late"})
}

// TestEventForwarderCloseIdle: a turn that produced no events still closes
// the stream — the zero-event guard reads hasEvents, not the channel.
func TestEventForwarderCloseIdle(t *testing.T) {
	events := make(chan proto.Event, 1)
	f := newEventForwarder(events)
	go f.pump()
	f.close()
	select {
	case _, ok := <-events:
		if ok {
			t.Fatal("idle forwarder closed with an unexpected event")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("idle forwarder did not close the events channel")
	}
	if f.hasEvents() {
		t.Fatal("hasEvents = true for a turn with zero pushes")
	}
}
