package acquisition

import (
	"context"
	"errors"
	"github.com/dingding229/mediatool-plugin/sdk/contracts"
	deferutil "media-tool/internal/platform/cleanup"
	dbutil "media-tool/internal/platform/database"
	"media-tool/internal/platform/outbox"
	"log/slog"
	"time"
)

type cleanupOutcome struct {
	AllLocalMissing bool
	MissingFiles    int
	DeleteFiles     bool
}

// Called only after both provider absence and every owned local file's absence
// have been read back. Request/unknown paths cannot call this commit point.
func (e Engine) finishCleanupConfirmed(ctx context.Context, id string) error {
	return e.finishCleanupConfirmedWithOutcome(ctx, id, cleanupOutcome{DeleteFiles: true})
}

func (e Engine) finishCleanupConfirmedWithOutcome(ctx context.Context, id string, outcome cleanupOutcome) error {
	tx, err := e.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer deferutil.Rollback(ctx, tx)
	message := "已读回确认种子和登记下载文件均不存在；云端媒体和STRM保留"
	if outcome.AllLocalMissing {
		message = "本地源文件已不存在，已视为清理，仅移除下载器任务；云端媒体和STRM保留"
	} else if outcome.MissingFiles > 0 {
		message = "已清理现存本地源文件并移除下载器任务（部分本地文件原本已不存在，视为已清理）；云端媒体和STRM保留"
	}
	var approved time.Time
	err = tx.QueryRow(ctx, `UPDATE download_cleanup_requests SET state='succeeded',message=$2,updated_at=now() WHERE task_id=$1 AND state IN('deleting','uncertain') RETURNING approved_at`, id, message).Scan(&approved)
	if err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE download_tasks SET seeding_state='removed',updated_at=now() WHERE id=$1`, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errors.New("download unavailable")
	}
	for _, typ := range []string{"download.files.deleted", "download.task.deleted"} {
		if err = outbox.EmitVersionTx(ctx, tx, typ, id, approved.UTC().Format(time.RFC3339Nano), contracts.DownloadDeleted{TaskID: id, FilesDeleted: true}); err != nil {
			return err
		}
	}
	if _, err = tx.Exec(ctx, `INSERT INTO audit_logs(actor,action,details)VALUES('administrator','download.cleanup_complete',jsonb_build_object('taskId',$1::text,'cloudMediaPreserved',true,'strmKeyPreserved',true,'allLocalMissing',$2::boolean,'missingLocalFiles',$3::integer,'deleteFiles',$4::boolean))`, id, outcome.AllLocalMissing, outcome.MissingFiles, outcome.DeleteFiles); err != nil {
		return err
	}
	if err = dbutil.Commit(ctx, tx); err != nil {
		return err
	}
	if outcome.MissingFiles > 0 {
		slog.Info("download cleanup completed with missing local files treated as cleaned",
			"module", "acquisition",
			"taskId", id,
			"allLocalMissing", outcome.AllLocalMissing,
			"missingLocalFiles", outcome.MissingFiles,
			"deleteFiles", outcome.DeleteFiles,
		)
	}
	return nil
}
