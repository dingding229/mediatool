package httpapi

import (
	"context"
	"media-tool/internal/modules/classification"
	"media-tool/internal/modules/jobs"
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

	// Probes store ready/unavailable/unchecked; 'failed' only exists in legacy rows.
	err := a.Deps.DB.QueryRow(ctx, `SELECT
		EXISTS(SELECT 1 FROM integrations WHERE kind IN ('open115','clouddrive2') AND enabled AND last_check_state NOT IN ('unavailable','failed')),
		EXISTS(SELECT 1 FROM integrations WHERE kind='qbittorrent' AND enabled AND last_check_state NOT IN ('unavailable','failed')),
		EXISTS(SELECT 1 FROM integrations WHERE kind='tmdb' AND enabled AND last_check_state NOT IN ('unavailable','failed')),
		EXISTS(SELECT 1 FROM site_definitions) AND EXISTS(SELECT 1 FROM integrations WHERE kind='ptsite' AND enabled AND last_check_state NOT IN ('unavailable','failed')),
		(SELECT count(*) FROM integrations WHERE kind='ptsite'),
		(SELECT count(*) FROM subscriptions),
		(SELECT count(*) FROM download_tasks),
		(SELECT count(*) FROM media_assets),
		(SELECT count(*) FROM search_runs WHERE created_at >= date_trunc('day', now())),
		(SELECT count(*) FROM jobs WHERE ` + jobs.UnresolvedFailedWhereSQL() + `),
		(SELECT count(*) FROM library_candidates WHERE state IN ('pending','needs_output_reconciliation','needs_confirmation')),
		(SELECT count(*) FROM ops_alerts WHERE state='active' AND acknowledged_at IS NULL),
		(SELECT count(*) FROM transfer_tasks WHERE state IN ('pending','starting','uploading','verified','artifacts_pending','failed','paused','uncertain','needs_output_reconciliation')),
		(SELECT count(*) FROM manual_download_tasks WHERE state IN ('pending','submitting','downloading','uncertain','failed','blocked'))
	`).Scan(
		&hasStorage, &hasDownloader, &hasTMDB, &hasSites,
		&sitesCount, &subsCount, &downloadsCount,
		&mediaCount, &todaySearches,
		&failedJobs, &pendingCandidates, &activeAlerts,
		&pendingTransfers, &manualDownloads,
	)
	if err != nil {
		fail(w, 503, "dashboard_unavailable", "读取首页运行摘要失败")
		return
	}

	policy, err := (classification.Repository{DB: a.Deps.DB}).Get(ctx)
	if err != nil {
		fail(w, 503, "dashboard_unavailable", "读取分类配置状态失败")
		return
	}
	hasClassification := len(policy.Value.Groups) > 0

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
