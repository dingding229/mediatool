package httpapi

import (
	"context"
	"media-tool/internal/modules/classification"
	"net/http"
	"time"
)

type dashboardOnboardingStep struct {
	Key  string `json:"key"`
	Done bool   `json:"done"`
}

// dashboardSummary provides a single read-only aggregation for the home dashboard,
// including the 5-step onboarding checklist (115/CD2, downloader, TMDB, PT sites, classification).
func (a *API) dashboardSummary(w http.ResponseWriter, r *http.Request) {
	if a.Deps.DB == nil {
		fail(w, 503, "dashboard_unavailable", "请先连接数据库并执行迁移")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	var (
		hasStorage, hasDownloader, hasTMDB, hasSites bool
		sitesCount, subsCount, downloadsCount        int
		mediaCount, todaySearches                    int
		failedJobs, pendingCandidates, activeAlerts  int
		pendingTransfers, manualDownloads            int
	)

	_ = a.Deps.DB.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM integrations WHERE kind IN ('open115','clouddrive2') AND enabled),
		EXISTS(SELECT 1 FROM integrations WHERE kind='qbittorrent' AND enabled),
		EXISTS(SELECT 1 FROM integrations WHERE kind='tmdb' AND enabled),
		EXISTS(SELECT 1 FROM integrations WHERE kind='ptsite' AND enabled),
		(SELECT count(*) FROM integrations WHERE kind='ptsite'),
		(SELECT count(*) FROM subscriptions),
		(SELECT count(*) FROM download_tasks),
		(SELECT count(*) FROM media_assets),
		(SELECT count(*) FROM search_runs WHERE created_at >= date_trunc('day', now())),
		(SELECT count(*) FROM jobs WHERE state='failed'),
		(SELECT count(*) FROM media_candidates WHERE state='needs_confirmation'),
		(SELECT count(*) FROM ops_alerts WHERE acked_at IS NULL),
		(SELECT count(*) FROM transfer_tasks WHERE state IN ('queued','running','failed','needs_action')),
		(SELECT count(*) FROM manual_downloads WHERE state IN ('queued','downloading','needs_action'))
	`).Scan(
		&hasStorage, &hasDownloader, &hasTMDB, &hasSites,
		&sitesCount, &subsCount, &downloadsCount,
		&mediaCount, &todaySearches,
		&failedJobs, &pendingCandidates, &activeAlerts,
		&pendingTransfers, &manualDownloads,
	)

	hasClassification := false
	if policy, err := (classification.Repository{DB: a.Deps.DB}).Get(ctx); err == nil && len(policy.Value.Groups) > 0 {
		hasClassification = true
	}

	steps := []dashboardOnboardingStep{
		{Key: "storage", Done: hasStorage},
		{Key: "downloader", Done: hasDownloader},
		{Key: "tmdb", Done: hasTMDB},
		{Key: "sites", Done: hasSites},
		{Key: "classification", Done: hasClassification},
	}
	completed := 0
	for _, s := range steps {
		if s.Done {
			completed++
		}
	}

	write(w, 200, map[string]any{
		"onboarding": map[string]any{
			"steps":     steps,
			"completed": completed,
			"total":     len(steps),
			"complete":  completed == len(steps),
		},
		"counts": map[string]int{
			"sites":         sitesCount,
			"subscriptions": subsCount,
			"downloads":     downloadsCount,
			"mediaFiles":    mediaCount,
			"todaySearches": todaySearches,
		},
		"pending": map[string]int{
			"failedJobs":       failedJobs,
			"candidates":       pendingCandidates,
			"alerts":           activeAlerts,
			"pendingTransfers": pendingTransfers,
			"manualDownloads":  manualDownloads,
		},
	})
}
