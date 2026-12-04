package acquisition

import (
	"context"
	"media-tool/internal/modules/storage"
	deferutil "media-tool/internal/platform/cleanup"
	dbutil "media-tool/internal/platform/database"
	"strings"
)

type verifiedTransferEvidence struct {
	transferID          string
	taskID              string
	fileID              string
	integrationID       string
	mediaState          string
	sourceSHA1          string
	cloudState          string
	providerFileID      string
	fullPath            string
	localSize           int64
	cloudSize           int64
	hasSTRM             bool
	pendingJournalCount int
}

// verifiedTransferEvidenceOK requires complete DB and live-cloud proof before
// advancing a stalled verified transfer to imported. Never blindly flips state.
func verifiedTransferEvidenceOK(ev verifiedTransferEvidence, remote storage.File) bool {
	if ev.mediaState != "imported" ||
		strings.TrimSpace(ev.sourceSHA1) == "" ||
		ev.cloudState != "present" ||
		strings.TrimSpace(ev.providerFileID) == "" ||
		ev.localSize <= 0 ||
		ev.cloudSize != ev.localSize ||
		!ev.hasSTRM ||
		ev.pendingJournalCount > 0 {
		return false
	}
	if remote.IsDirectory ||
		remote.ID != ev.providerFileID ||
		remote.Size != ev.localSize ||
		!strings.EqualFold(remote.Hashes[2], ev.sourceSHA1) {
		return false
	}
	return true
}

// ReconcileVerifiedTransfers safely advances transfer_tasks stalled in 'verified'
// whose media is already imported and whose cloud file identity, size, SHA1,
// STRM entry, and artifact journal all pass live re-verification.
func (e Engine) ReconcileVerifiedTransfers(ctx context.Context) error {
	rows, err := e.DB.Query(ctx, `
SELECT t.id::text, d.id::text, f.id::text, t.integration_id::text,
       f.media_state, coalesce(t.source_sha1,''), coalesce(c.state,''),
       coalesce(c.provider_file_id,''), coalesce(c.full_path,''),
       f.size_bytes, coalesce(c.size_bytes,0),
       EXISTS(SELECT 1 FROM strm_entries s WHERE s.asset_id=f.id),
       (SELECT count(*) FROM media_artifact_journal j WHERE j.asset_id=f.id AND j.state<>'applied')
FROM transfer_tasks t
JOIN download_files f ON f.id=t.download_file_id
JOIN download_tasks d ON d.id=f.task_id
LEFT JOIN media_asset_bindings b ON b.download_file_id=f.id
LEFT JOIN media_assets a ON a.id=b.asset_id
LEFT JOIN cloud_files c ON c.id=a.cloud_file_id
WHERE t.state='verified' AND f.media_state='imported'
ORDER BY t.updated_at ASC
LIMIT 20`)
	if err != nil {
		return err
	}
	candidates := []verifiedTransferEvidence{}
	for rows.Next() {
		var ev verifiedTransferEvidence
		if err = rows.Scan(
			&ev.transferID, &ev.taskID, &ev.fileID, &ev.integrationID,
			&ev.mediaState, &ev.sourceSHA1, &ev.cloudState,
			&ev.providerFileID, &ev.fullPath,
			&ev.localSize, &ev.cloudSize,
			&ev.hasSTRM, &ev.pendingJournalCount,
		); err != nil {
			rows.Close()
			return err
		}
		candidates = append(candidates, ev)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, ev := range candidates {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err := e.reconcileOneVerifiedTransfer(ctx, ev); err != nil {
			continue
		}
	}
	return nil
}

func (e Engine) reconcileOneVerifiedTransfer(ctx context.Context, ev verifiedTransferEvidence) error {
	if ev.fullPath == "" || ev.sourceSHA1 == "" || ev.cloudState != "present" || ev.providerFileID == "" || !ev.hasSTRM || ev.pendingJournalCount > 0 {
		return nil
	}
	cloud, err := e.Connections.CloudByID(ctx, ev.integrationID)
	if err != nil {
		return err
	}
	remote, err := cloud.Find(ctx, ev.fullPath)
	if err != nil {
		return err
	}
	if !verifiedTransferEvidenceOK(ev, remote) {
		return nil
	}
	tx, err := e.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer deferutil.Rollback(ctx, tx)
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,714))`, ev.transferID); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE transfer_tasks SET state='imported',last_error='',updated_at=now() WHERE id=$1 AND state='verified'`, ev.transferID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 1 {
		if _, err = tx.Exec(ctx, `INSERT INTO audit_logs(actor,action,details)VALUES('worker','transfer.verified_reconciled',jsonb_build_object('transferId',$1::text,'assetId',$2::text,'taskId',$3::text))`, ev.transferID, ev.fileID, ev.taskID); err != nil {
			return err
		}
	}
	if err = dbutil.Commit(ctx, tx); err != nil {
		return err
	}
	if tag.RowsAffected() == 1 {
		return e.finishTask(ctx, ev.taskID)
	}
	return nil
}
