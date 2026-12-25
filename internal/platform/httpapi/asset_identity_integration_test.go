package httpapi

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"media-tool/internal/modules/integrations"
)

// The identity editor must start from the stored identity. Season 0 (specials)
// is a real value and must stay distinguishable from "no season recorded".
func TestAssetListReturnsCurrentIdentityNumbering(t *testing.T) {
	ctx, s := pluginHTTPFixture(t)
	_, err := s.DB.Exec(ctx, `INSERT INTO storage_connections(id,name,provider) VALUES('15151515-0000-4000-8000-000000000001','fixture','clouddrive2');
 INSERT INTO cloud_files(id,storage_id,full_path,size_bytes) VALUES
  ('15151515-0000-4000-8000-000000000011','15151515-0000-4000-8000-000000000001','/synthetic/special.mkv',1),
  ('15151515-0000-4000-8000-000000000012','15151515-0000-4000-8000-000000000001','/synthetic/legacy.mkv',1),
  ('15151515-0000-4000-8000-000000000013','15151515-0000-4000-8000-000000000001','/synthetic/movie.mkv',1),
  ('15151515-0000-4000-8000-000000000014','15151515-0000-4000-8000-000000000001','/synthetic/unbound.mkv',1);
 INSERT INTO media_assets(id,cloud_file_id) SELECT replace(id::text,'0000000000','0000000001')::uuid,id FROM cloud_files;
 INSERT INTO media_items(id,media_type,tmdb_id,title,release_year,metadata) VALUES('15151515-0000-4000-8000-000000000021','series',1396,'Show','2008','{}'),('15151515-0000-4000-8000-000000000022','movie',693134,'Film','2024','{}');
 INSERT INTO media_asset_bindings(asset_id,media_id,season,episode,episodes) VALUES
  ('15151515-0000-4000-8000-000000000111','15151515-0000-4000-8000-000000000021',0,3,'[3,4]'),
  ('15151515-0000-4000-8000-000000000112','15151515-0000-4000-8000-000000000021',2,5,'[]'),
  ('15151515-0000-4000-8000-000000000113','15151515-0000-4000-8000-000000000022',NULL,NULL,'[]');`)
	if err != nil {
		t.Fatal(err)
	}
	a := &API{Deps: Dependencies{DB: s.DB, Integrations: &integrations.Manager{}}}
	w := httptest.NewRecorder()
	a.listAssets(w, httptest.NewRequest("GET", "/api/v1/media/assets?page=1&pageSize=50", nil).WithContext(ctx))
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var body struct {
		Data struct {
			Items []struct {
				Path                     string
				TMDBID, Season, Episodes json.RawMessage
			}
		}
	}
	if err = json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	want := map[string][3]string{
		"/synthetic/special.mkv": {"1396", "0", "[3,4]"},
		"/synthetic/legacy.mkv":  {"1396", "2", "[5]"},
		"/synthetic/movie.mkv":   {"693134", "null", "[]"},
		"/synthetic/unbound.mkv": {"null", "null", "[]"},
	}
	if len(body.Data.Items) != len(want) {
		t.Fatal("unexpected item count", len(body.Data.Items))
	}
	for _, item := range body.Data.Items {
		got := [3]string{string(item.TMDBID), string(item.Season), string(item.Episodes)}
		if got != want[item.Path] {
			t.Errorf("%s: got %v want %v", item.Path, got, want[item.Path])
		}
	}
}
