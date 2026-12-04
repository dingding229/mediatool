package sitemetrics

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"github.com/dingding229/mediatool-plugin/sdk/contracts"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"media-tool/internal/modules/integrations"
	"media-tool/internal/modules/sites"
	deferutil "media-tool/internal/platform/cleanup"
	dbutil "media-tool/internal/platform/database"
	"media-tool/internal/platform/outbox"
	"net"
	"net/url"
	"strconv"
	"strings"
	"time"
)

func classifyCollectionError(err error) string {
	if err == nil {
		return ""
	}
	// 1. Structured timeout checks
	if errors.Is(err, context.DeadlineExceeded) {
		return "连接站点超时，请检查网络或代理设置"
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return "连接站点超时，请检查网络或代理设置"
	}

	// 2. Structured HTTP status / challenge markers from sites.Client
	var statusErr *sites.StatusError
	if errors.As(err, &statusErr) {
		if statusErr.Challenge || statusErr.Code == 503 || statusErr.Code == 429 {
			return "触发站点安全挑战或访问受限，请检查 Cookie、代理或 UA"
		}
		switch {
		case statusErr.Code == 401:
			return "登录失效，请更新 Cookie 或站点凭据"
		case statusErr.Code == 403:
			return "站点拒绝访问（HTTP 403），请检查 Cookie、UA 或安全挑战"
		case statusErr.Code >= 500:
			return "站点服务器暂时异常（HTTP 5xx），请稍后重试"
		default:
			return "站点返回异常状态码，请稍后重试"
		}
	}

	// 3. Structured site sentinel errors
	if errors.Is(err, sites.ErrChallenge) {
		return "触发站点安全挑战或访问受限，请检查 Cookie、代理或 UA"
	}
	if errors.Is(err, sites.ErrAuthentication) {
		return "登录失效，请更新 Cookie 或站点凭据"
	}
	if errors.Is(err, sites.ErrMetricsMissing) {
		return "站点页面结构变更或字段未匹配，请检查模板定义"
	}

	// 4. Structured TLS / x509 / network / URL transport errors
	var tlsRecordErr tls.RecordHeaderError
	var x509UnknownAuth x509.UnknownAuthorityError
	var x509HostnameErr x509.HostnameError
	var x509CertInvalid x509.CertificateInvalidError
	var urlErr *url.Error
	if errors.As(err, &tlsRecordErr) ||
		errors.As(err, &x509UnknownAuth) ||
		errors.As(err, &x509HostnameErr) ||
		errors.As(err, &x509CertInvalid) ||
		errors.As(err, &netErr) ||
		errors.As(err, &urlErr) ||
		errors.Is(err, io.EOF) ||
		errors.Is(err, io.ErrUnexpectedEOF) {
		return "站点网络连接异常，请检查网络或代理设置"
	}

	// 5. Last-resort fallback: explicit, unambiguous phrases only
	raw := strings.ToLower(strings.TrimSpace(err.Error()))
	switch {
	case strings.Contains(raw, "malformed http response") ||
		strings.Contains(raw, "transport connection broken"):
		return "站点网络连接异常，请检查网络或代理设置"
	case strings.Contains(raw, "站点指标未取得"):
		return "站点页面结构变更或字段未匹配，请检查模板定义"
	case strings.Contains(raw, "登录已失效") || strings.Contains(raw, "未登录"):
		return "登录失效，请更新 Cookie 或站点凭据"
	default:
		return "采集失败：请检查站点登录、挑战或网络连接"
	}
}

type Engine struct {
	DB          *pgxpool.Pool
	Connections *integrations.Manager
}

var ErrChanged = errors.New("site configuration changed while collecting metrics")

// The short save transaction locks the current account/definition, not the network
// call. Outdated or slower collections cannot overwrite newer snapshots.
func (e Engine) Save(ctx context.Context, id string, revision int64, fingerprint string, started time.Time, m sites.Metrics, collectionErr error) error {
	tx, err := e.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer deferutil.Rollback(ctx, tx)
	var current int64
	var enabled bool
	var definitionID string
	if err = tx.QueryRow(ctx, `SELECT revision,enabled,coalesce(settings->>'definitionId','') FROM integrations WHERE id=$1 AND kind='ptsite' FOR SHARE`, id).Scan(&current, &enabled, &definitionID); err != nil {
		return ErrChanged
	}
	if !enabled || current != revision {
		return ErrChanged
	}
	if fingerprint != "" {
		var raw, common []byte
		var commit string
		if err = tx.QueryRow(ctx, `SELECT definition,common_definition,source_commit FROM site_definitions WHERE id=$1 FOR SHARE`, definitionID).Scan(&raw, &common, &commit); err != nil {
			return ErrChanged
		}
		if fingerprint != sites.DefinitionFingerprint(raw, common, commit) {
			return ErrChanged
		}
	}
	var changed pgconn.CommandTag
	if collectionErr != nil {
		msg := classifyCollectionError(collectionErr)
		changed, err = tx.Exec(ctx, `INSERT INTO site_metrics(account_id,state,message,account_revision,attempted_at) VALUES($1,'failed',$2,$3,$4) ON CONFLICT(account_id) DO UPDATE SET state='failed',message=excluded.message,attempted_at=excluded.attempted_at WHERE site_metrics.attempted_at<excluded.attempted_at`, id, msg, revision, started)
	} else {
		raw, _ := json.Marshal(m)
		changed, err = tx.Exec(ctx, `INSERT INTO site_metrics(account_id,metrics,collected_at,attempted_at,state,account_revision,definition_fingerprint,message) VALUES($1,$2,now(),$3,$4,$5,$6,'') ON CONFLICT(account_id) DO UPDATE SET metrics=excluded.metrics,collected_at=now(),attempted_at=excluded.attempted_at,state=excluded.state,account_revision=excluded.account_revision,definition_fingerprint=excluded.definition_fingerprint,message='' WHERE site_metrics.attempted_at<excluded.attempted_at`, id, raw, started, sites.MetricsState(m), revision, fingerprint)
	}
	if err != nil {
		return err
	}
	// Each successful, newer collection is a separate fact; failed/stale/replayed attempts emit nothing.
	if collectionErr == nil && changed.RowsAffected() == 1 {
		if err = outbox.EmitVersionTx(ctx, tx, "site.metrics.refreshed", id, strconv.FormatInt(revision, 10)+":"+started.UTC().Format(time.RFC3339Nano), contracts.SiteMetricsRefreshed{AccountID: id, AccountRevision: revision, State: sites.MetricsState(m), AttemptedAt: started}); err != nil {
			return err
		}
	}
	return dbutil.Commit(ctx, tx)
}
