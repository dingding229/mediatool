package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"media-tool/internal/modules/sitemetrics"
	"media-tool/internal/modules/sites"
	"net/http"
	"time"
)

type siteMetricAccountView struct {
	AccountID   string         `json:"accountId"`
	Name        string         `json:"name"`
	IconURL     string         `json:"iconUrl"`
	Enabled     bool           `json:"enabled"`
	Metrics     *sites.Metrics `json:"metrics"`
	CollectedAt *time.Time     `json:"collectedAt"`
	AttemptedAt *time.Time     `json:"attemptedAt"`
	State       string         `json:"state"`
	Message     string         `json:"message"`
	Stale       bool           `json:"stale"`
}

func (a *API) siteMetrics(w http.ResponseWriter, r *http.Request) {
	if !a.integrationReady(w) {
		return
	}
	rows, err := a.Deps.DB.Query(r.Context(), `SELECT i.id::text,i.name,i.enabled,i.revision,s.metrics,s.collected_at,s.attempted_at,coalesce(s.state,'not_synced'),coalesce(s.message,''),coalesce(s.account_revision,0),coalesce(s.definition_fingerprint,''),coalesce(d.definition,'{}'::jsonb),coalesce(d.common_definition,'{}'::jsonb),coalesce(d.source_commit,'') FROM integrations i LEFT JOIN site_metrics s ON s.account_id=i.id LEFT JOIN site_definitions d ON d.id=i.settings->>'definitionId' WHERE i.kind='ptsite' ORDER BY i.name`)
	if err != nil {
		fail(w, 503, "metrics_unavailable", "站点指标暂不可用")
		return
	}
	defer rows.Close()
	out := []siteMetricAccountView{}
	for rows.Next() {
		var id, name, state, message, fingerprint, sourceCommit string
		var enabled bool
		var rev, saved int64
		var raw, definition, common []byte
		var collected, attempted *time.Time
		if err = rows.Scan(&id, &name, &enabled, &rev, &raw, &collected, &attempted, &state, &message, &saved, &fingerprint, &definition, &common, &sourceCommit); err != nil {
			fail(w, 503, "metrics_unavailable", "指标读取失败")
			return
		}
		iconURL := ""
		var m *sites.Metrics
		if len(raw) > 0 && string(raw) != "null" {
			var parsed sites.Metrics
			if json.Unmarshal(raw, &parsed) != nil {
				fail(w, 503, "operation_failed", "读取或写入失败，请稍后重试")
				return
			}
			m = &parsed
		}
		if cfg, e := sites.DecodeStored(definition, common); e == nil {
			if t, ok := sites.GoTemplate(cfg.ID); ok {
				name = t.Name
				iconURL = "/api/v1/pt/templates/" + t.ID + "/favicon?v=" + t.Version
			}
		}
		out = append(out, siteMetricAccountView{AccountID: id, Name: name, IconURL: iconURL, Enabled: enabled, Metrics: m, CollectedAt: collected, AttemptedAt: attempted, State: state, Message: message, Stale: collected != nil && (rev != saved || state == "failed" || fingerprint != sites.DefinitionFingerprint(definition, common, sourceCommit))})
	}
	if rows.Err() != nil {
		fail(w, 503, "metrics_unavailable", "指标读取失败")
		return
	}
	write(w, 200, out)
}
func (a *API) syncSiteMetrics(w http.ResponseWriter, r *http.Request) {
	if !a.integrationReady(w) {
		return
	}
	var in struct {
		AccountID string `json:"accountId"`
	}
	if !decode(w, r, &in) {
		return
	}
	profiles, err := a.Deps.Integrations.Repository.List(r.Context())
	if err != nil {
		fail(w, 503, "metrics_unavailable", "账号读取失败")
		return
	}
	if in.AccountID != "" {
		found := false
		for _, p := range profiles {
			if p.Kind == "ptsite" && p.ID == in.AccountID {
				found = true
				if !p.Enabled {
					fail(w, 400, "site_account_disabled", "该站点账号已停用，请先启用后再执行采集")
					return
				}
				break
			}
		}
		if !found {
			fail(w, 404, "site_account_not_found", "未找到指定站点账号")
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 75*time.Second)
	defer cancel()
	done, failed := 0, 0
	for _, p := range profiles {
		if p.Kind != "ptsite" || !p.Enabled || in.AccountID != "" && in.AccountID != p.ID {
			continue
		}
		done++
		if done > 16 {
			break
		}
		err = (sitemetrics.Engine{DB: a.Deps.DB, Connections: a.Deps.Integrations}).Collect(ctx, p.ID)
		if errors.Is(err, sitemetrics.ErrBusy) || errors.Is(err, sitemetrics.ErrChanged) {
			continue
		}
		if errors.Is(err, sitemetrics.ErrCollection) {
			failed++
			continue
		}
		if err != nil {
			fail(w, 503, "metrics_save_failed", "采集或保存失败，请刷新核对站点结果")
			return
		}
	}
	write(w, 200, map[string]any{"failed": failed, "attempted": min(done, 16), "remainingMayExist": done > 16})
}
