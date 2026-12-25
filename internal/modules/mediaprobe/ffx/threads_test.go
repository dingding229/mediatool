package ffx

import (
	"slices"
	"testing"
	"time"
)

func TestDefaultDecodeThreadsStayBounded(t *testing.T) {
	for cpus, want := range map[int]int{1: 1, 2: 1, 3: 1, 4: 2, 10: 2, 64: 2} {
		if got := defaultDecodeThreads(cpus); got != want {
			t.Fatalf("cpus=%d threads=%d want=%d", cpus, got, want)
		}
	}
	r, err := New(Config{})
	if err != nil || r.config.DecodeThreads < 1 || r.config.DecodeThreads > 2 {
		t.Fatal("default decoder threads are not bounded", err)
	}
}

// ffmpeg applies -threads to the next file on the command line, so the decoder
// limit must precede -i; a value after -i only limits the mjpeg encoder.
func TestStillLimitsDecoderAndEncoderThreads(t *testing.T) {
	r, err := New(Config{DecodeThreads: 3})
	if err != nil {
		t.Fatal(err)
	}
	_, args, _, err := r.arguments(syntheticURL, time.Second, Options{}, true)
	if err != nil {
		t.Fatal(err)
	}
	input := slices.Index(args, "-i")
	if input < 0 {
		t.Fatal("missing input")
	}
	value := func(list []string, flag string) string {
		if i := slices.Index(list, flag); i >= 0 && i+1 < len(list) {
			return list[i+1]
		}
		return ""
	}
	if value(args[:input], "-threads") != "3" || value(args[:input], "-filter_threads") != "1" || value(args[input:], "-threads") != "1" {
		t.Fatal("unbounded still threads", args)
	}
	_, probe, _, err := r.arguments(syntheticURL, 0, Options{}, false)
	if err != nil || slices.Contains(probe, "-filter_threads") || slices.Contains(probe, "-threads") {
		t.Fatal("ffprobe arguments changed", probe, err)
	}
}
