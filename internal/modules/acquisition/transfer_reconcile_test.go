package acquisition

import (
	"media-tool/internal/modules/storage"
	"testing"
)

func TestVerifiedTransferEvidenceOK(t *testing.T) {
	validEv := verifiedTransferEvidence{
		mediaState:          "imported",
		sourceSHA1:          "aabbcc",
		cloudState:          "present",
		providerFileID:      "pid-1",
		localSize:           1024,
		cloudSize:           1024,
		hasSTRM:             true,
		pendingJournalCount: 0,
	}
	validRemote := storage.File{
		ID:     "pid-1",
		Size:   1024,
		Hashes: map[uint32]string{2: "AABBCC"},
	}

	if !verifiedTransferEvidenceOK(validEv, validRemote) {
		t.Fatal("expected full evidence to pass")
	}
	badCases := []struct {
		name   string
		mutate func(*verifiedTransferEvidence, *storage.File)
	}{
		{"missing_sha1", func(e *verifiedTransferEvidence, _ *storage.File) { e.sourceSHA1 = "" }},
		{"media_not_imported", func(e *verifiedTransferEvidence, _ *storage.File) { e.mediaState = "artifacts_pending" }},
		{"cloud_not_present", func(e *verifiedTransferEvidence, _ *storage.File) { e.cloudState = "missing" }},
		{"no_strm", func(e *verifiedTransferEvidence, _ *storage.File) { e.hasSTRM = false }},
		{"pending_journal", func(e *verifiedTransferEvidence, _ *storage.File) { e.pendingJournalCount = 1 }},
		{"remote_is_dir", func(_ *verifiedTransferEvidence, r *storage.File) { r.IsDirectory = true }},
		{"remote_id_mismatch", func(_ *verifiedTransferEvidence, r *storage.File) { r.ID = "other" }},
		{"remote_size_mismatch", func(_ *verifiedTransferEvidence, r *storage.File) { r.Size = 999 }},
		{"remote_sha1_mismatch", func(_ *verifiedTransferEvidence, r *storage.File) { r.Hashes = map[uint32]string{2: "deadbeef"} }},
	}
	for _, tc := range badCases {
		t.Run(tc.name, func(t *testing.T) {
			ev := validEv
			rem := validRemote
			tc.mutate(&ev, &rem)
			if verifiedTransferEvidenceOK(ev, rem) {
				t.Fatalf("expected %s to be rejected", tc.name)
			}
		})
	}
}
