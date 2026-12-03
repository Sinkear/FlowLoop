package daemon

import (
	"context"
	"testing"
	"time"
)

// TestDeadlineSchedulerOrdersAndReplaces pins the heap contract behind the
// single timer: earliest deadline first, set on an existing key re-arms it,
// and removal keeps the key→position index consistent.
func TestDeadlineSchedulerOrdersAndReplaces(t *testing.T) {
	d := &Daemon{}
	s := newDeadlineScheduler(d)
	now := time.Now()

	s.set(deadlineVerify, "", now.Add(time.Minute))
	s.set(deadlineSchedule, "b", now.Add(2*time.Minute))
	s.set(deadlineSchedule, "a", now.Add(30*time.Second))

	s.mu.Lock()
	if len(s.heap) != 3 || len(s.index) != 3 {
		t.Fatalf("heap=%d index=%d, want 3/3", len(s.heap), len(s.index))
	}
	if s.heap[0].id != "a" {
		t.Fatalf("head id = %q, want a (earliest)", s.heap[0].id)
	}
	s.mu.Unlock()

	// Re-arm "a" later: it must lose the head, the entry count must not grow,
	// and the index must point at the moved entry.
	s.set(deadlineSchedule, "a", now.Add(3*time.Minute))
	s.mu.Lock()
	if len(s.heap) != 3 || len(s.index) != 3 {
		t.Fatalf("after re-arm heap=%d index=%d, want 3/3", len(s.heap), len(s.index))
	}
	if s.heap[0].kind != deadlineVerify {
		t.Fatalf("head kind = %d, want verify (now earliest)", s.heap[0].kind)
	}
	for i, e := range s.heap {
		if got := s.index[schedKey(e.kind, e.id)]; got != i {
			t.Fatalf("index[%s] = %d, want %d", e.id, got, i)
		}
	}
	s.mu.Unlock()

	s.remove(deadlineSchedule, "b")
	s.remove(deadlineSchedule, "does-not-exist") // no-op, must not corrupt
	s.mu.Lock()
	if len(s.heap) != 2 || len(s.index) != 2 {
		t.Fatalf("after remove heap=%d index=%d, want 2/2", len(s.heap), len(s.index))
	}
	s.mu.Unlock()

	s.removeKind(deadlineSchedule)
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.heap) != 1 || s.heap[0].kind != deadlineVerify {
		t.Fatalf("after removeKind heap=%+v, want only verify", s.heap)
	}
	if len(s.index) != 1 {
		t.Fatalf("index size = %d, want 1", len(s.index))
	}
}

// TestDeadlineSchedulerFiresDue proves the run loop actually executes due
// entries (not merely orders them): an armed deadline that is already past
// is popped and handed to its handler on the next turn.
func TestDeadlineSchedulerFiresDue(t *testing.T) {
	d := &Daemon{}
	d.sched = newDeadlineScheduler(d)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() {
		d.sched.run(ctx)
		close(done)
	}()

	// An unknown run id makes runWatchdogTick a no-op handler: this exercises
	// the execute path without a DB, and an empty watchdog map proves the
	// handler ran and did not re-arm itself.
	d.sched.set(deadlineWatchdog, "no-such-run", time.Now())
	deadline := time.Now().Add(2 * time.Second)
	for {
		d.sched.mu.Lock()
		empty := len(d.sched.heap) == 0
		d.sched.mu.Unlock()
		if empty {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("scheduler did not consume the due deadline")
		}
		time.Sleep(10 * time.Millisecond)
	}
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("scheduler did not stop on context cancellation")
	}
}
