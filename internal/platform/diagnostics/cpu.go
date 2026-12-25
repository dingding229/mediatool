package diagnostics

import (
	"context"
	"log/slog"
	"math"
	"runtime"
	"syscall"
	"time"
)

const (
	sampleInterval = 5 * time.Minute
	highCores      = 1.0
	highFor        = 10 * time.Minute
	repeatAfter    = time.Hour
)

// sample holds counters only; nothing here identifies users, media or URLs.
type sample struct {
	at         time.Time
	cpu        time.Duration
	goroutines int
	gc         uint32
	allocated  uint64
	heap       uint64
}

type report struct {
	cores       float64
	lasted      time.Duration
	goroutines  int
	gc          uint32
	allocatedMB uint64
	heapMB      uint64
}

// cpuWatch reports when every sample over highFor averaged above highCores.
type cpuWatch struct {
	last, start sample
	high        bool
	reported    time.Time
}

func (w *cpuWatch) observe(now sample) (report, bool) {
	previous := w.last
	w.last = now
	elapsed := now.at.Sub(previous.at)
	if previous.at.IsZero() || elapsed <= 0 {
		return report{}, false
	}
	if float64(now.cpu-previous.cpu)/float64(elapsed) <= highCores {
		w.high = false
		return report{}, false
	}
	if !w.high {
		w.high, w.start = true, previous
	}
	lasted := now.at.Sub(w.start.at)
	if lasted < highFor || (!w.reported.IsZero() && now.at.Sub(w.reported) < repeatAfter) {
		return report{}, false
	}
	w.reported = now.at
	return report{
		cores:       math.Round(float64(now.cpu-w.start.cpu)/float64(lasted)*100) / 100,
		lasted:      lasted,
		goroutines:  now.goroutines,
		gc:          now.gc - w.start.gc,
		allocatedMB: (now.allocated - w.start.allocated) >> 20,
		heapMB:      now.heap >> 20,
	}, true
}

// readSample measures this process only: ffmpeg and plugin workers are
// children and are not included.
func readSample() (sample, error) {
	var usage syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &usage); err != nil {
		return sample{}, err
	}
	var memory runtime.MemStats
	runtime.ReadMemStats(&memory)
	return sample{
		at:         time.Now(),
		cpu:        time.Duration(usage.Utime.Nano() + usage.Stime.Nano()),
		goroutines: runtime.NumGoroutine(),
		gc:         memory.NumGC,
		allocated:  memory.TotalAlloc,
		heap:       memory.HeapAlloc,
	}, nil
}

func watchCPU(ctx context.Context, logger *slog.Logger) {
	ticker := time.NewTicker(sampleInterval)
	defer ticker.Stop()
	watchSamples(ctx, logger, ticker.C, readSample)
}

func watchSamples(ctx context.Context, logger *slog.Logger, ticks <-chan time.Time, read func() (sample, error)) {
	var watch cpuWatch
	for {
		if now, err := read(); err == nil {
			if r, high := watch.observe(now); high {
				logger.Warn("sustained high CPU in the application process",
					"cores", r.cores, "minutes", int(r.lasted.Minutes()), "goroutines", r.goroutines,
					"gc_cycles", r.gc, "allocated_mb", r.allocatedMB, "heap_mb", r.heapMB)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-ticks:
		}
	}
}
