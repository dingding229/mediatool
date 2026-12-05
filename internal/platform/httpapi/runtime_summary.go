package httpapi

import (
	"golang.org/x/sys/unix"
	"media-tool/internal/modules/jobs"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type runtimeServerMetrics struct {
	Scope           string    `json:"scope"`
	Timezone        string    `json:"timezone"`
	SampledAt       time.Time `json:"sampledAt"`
	ProcAvailable   bool      `json:"procAvailable"`
	LoadAverage     []float64 `json:"loadAverage,omitempty"`
	MemoryTotal     uint64    `json:"memoryTotal,omitempty"`
	MemoryAvailable uint64    `json:"memoryAvailable,omitempty"`
	MemoryUsed      uint64    `json:"memoryUsed,omitempty"`
	UptimeSeconds   float64   `json:"uptimeSeconds,omitempty"`
	DiskTotal       uint64    `json:"diskTotal,omitempty"`
	DiskAvailable   uint64    `json:"diskAvailable,omitempty"`
	DiskScope       string    `json:"diskScope,omitempty"`
}

type runtimeSummaryResponse struct {
	Server            runtimeServerMetrics `json:"server"`
	Daily             map[string]int64     `json:"daily"`
	UnavailableCounts []string             `json:"unavailableCounts"`
}

// Host proc is a read-only, explicitly configured mount; never enable privileged mode.
func (a *API) runtimeSummary(w http.ResponseWriter, r *http.Request) {
	metrics := runtimeServerMetrics{
		Scope:         "host",
		Timezone:      "Asia/Shanghai",
		SampledAt:     time.Now(),
		ProcAvailable: false,
	}
	proc := a.Config.HostProcDir
	if proc == "" {
		proc = "/proc"
	}
	if raw, err := os.ReadFile(filepath.Join(proc, "loadavg")); err == nil {
		fields := strings.Fields(string(raw))
		if len(fields) >= 3 {
			load := []float64{}
			for _, v := range fields[:3] {
				n, _ := strconv.ParseFloat(v, 64)
				load = append(load, n)
			}
			metrics.LoadAverage = load
			metrics.ProcAvailable = true
		}
	}
	if raw, err := os.ReadFile(filepath.Join(proc, "meminfo")); err == nil {
		values := map[string]uint64{}
		for _, line := range strings.Split(string(raw), "\n") {
			f := strings.Fields(line)
			if len(f) > 1 {
				n, _ := strconv.ParseUint(f[1], 10, 64)
				values[strings.TrimSuffix(f[0], ":")] = n * 1024
			}
		}
		if total := values["MemTotal"]; total > 0 {
			available := values["MemAvailable"]
			metrics.MemoryTotal = total
			metrics.MemoryAvailable = available
			metrics.MemoryUsed = total - min(total, available)
		}
	}
	if raw, err := os.ReadFile(filepath.Join(proc, "uptime")); err == nil {
		f := strings.Fields(string(raw))
		if len(f) > 0 {
			n, _ := strconv.ParseFloat(f[0], 64)
			metrics.UptimeSeconds = n
		}
	}
	var disk unix.Statfs_t
	if err := unix.Statfs(a.Config.STRMOutputDir, &disk); err == nil {
		metrics.DiskTotal = uint64(disk.Blocks) * uint64(disk.Bsize)
		metrics.DiskAvailable = uint64(disk.Bavail) * uint64(disk.Bsize)
		metrics.DiskScope = "STRM 数据目录所在文件系统"
	}
	counts := map[string]int64{}
	errors := []string{}
	if a.Deps.DB != nil {
		for name, sql := range map[string]string{
			"sites":         "SELECT count(*) FROM integrations WHERE kind='ptsite' AND enabled",
			"subscriptions": "SELECT count(*) FROM subscriptions WHERE enabled",
			"downloads":     "SELECT count(*) FROM download_tasks WHERE download_state NOT IN ('failed','cancelled')",
			"transfers":     "SELECT count(*) FROM transfer_tasks WHERE state NOT IN ('failed','imported','cancelled')",
			"media":         "SELECT count(*) FROM media_assets",
			"todaySearches": "SELECT count(*) FROM search_runs WHERE created_at >= date_trunc('day',now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai'",
			"failedJobs":    "SELECT count(*) FROM jobs WHERE " + jobs.UnresolvedFailedWhereSQL(),
		} {
			var n int64
			if err := a.Deps.DB.QueryRow(r.Context(), sql).Scan(&n); err == nil {
				counts[name] = n
			} else {
				errors = append(errors, name)
			}
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	write(w, 200, runtimeSummaryResponse{Server: metrics, Daily: counts, UnavailableCounts: errors})
}
