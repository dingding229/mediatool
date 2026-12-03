package catalog

import (
	"context"
	"fmt"
	"media-tool/internal/modules/classification"
	"media-tool/internal/modules/imageedit"
	"net/url"
	"strconv"
	"strings"
)

// Parent identities represent persisted works and season numbers, not a page's
// first physical file. Bind parent filters before grouping/paging.
const managedMembers = ` FROM media_assets a JOIN cloud_files f ON f.id=a.cloud_file_id LEFT JOIN media_asset_bindings b ON b.asset_id=a.id LEFT JOIN media_items m ON m.id=b.media_id `

func (e Engine) managed(ctx context.Context, out Page, q, kind, category string) (Page, error) {
	policy, err := (classification.Repository{DB: e.DB}).Get(ctx)
	if err != nil {
		return out, ErrUnavailable
	}
	out.Categories = categoryOptions(policy.Value)
	if category != "" && category != "unclassified" {
		found := false
		for _, v := range out.Categories {
			found = found || v.ID == category
		}
		if !found {
			return out, ErrInvalid
		}
	}
	parent := out.ParentID
	displayKind := "CASE WHEN m.media_type='series' THEN 'episode' ELSE 'movie' END"
	if parent == "" {
		displayKind = "m.media_type"
	} else if strings.HasPrefix(parent, "series_") {
		displayKind = "'season'"
	}
	where := ` WHERE ($1='' OR coalesce(v.metadata->>'title',f.full_path) ILIKE '%'||$1||'%') AND ($2='' OR m.media_type=$2)`
	args := []any{q, kind}
	fields := `a.id::text id,coalesce(v.metadata->>'title',regexp_replace(f.full_path,'^.*/','','g')) title,coalesce(v.metadata->>'year','') item_year,coalesce(m.media_type,'unknown') media_type,coalesce(v.metadata->>'overview','') overview,coalesce(m.metadata->>'posterPath','') poster,coalesce(m.metadata->>'backdropPath','') backdrop,f.full_path file_path,f.state,b.season,b.episode,CASE WHEN m.media_type='series' THEN 'Episode' ELSE 'Movie' END type`
	order := `season NULLS LAST,episode NULLS LAST,id`
	if parent != "" {
		parts := strings.Split(parent, "_")
		if len(parts) < 2 || (parts[0] != "series" && parts[0] != "season") || !uuidID.MatchString(parts[1]) {
			return out, ErrInvalid
		}
		args = append(args, parts[1])
		where += ` AND b.media_id=$3::uuid AND m.media_type='series'`
		if parts[0] == "season" {
			if len(parts) != 3 {
				return out, ErrInvalid
			}
			n, err := strconv.Atoi(parts[2])
			if err != nil || n < 0 || n > 10000 {
				return out, ErrInvalid
			}
			args = append(args, n)
			where += ` AND b.season=$4 AND b.episode IS NOT NULL GROUP BY m.id,b.season,b.episode`
			fields = `(array_agg(a.id::text ORDER BY (f.state='present') DESC,a.id))[1] id,max(coalesce(v.metadata->>'title',regexp_replace(f.full_path,'^.*/','','g'))) title,max(coalesce(v.metadata->>'year','')) item_year,'series' media_type,max(coalesce(v.metadata->>'overview','')) overview,max(coalesce(m.metadata->>'posterPath','')) poster,max(coalesce(m.metadata->>'backdropPath','')) backdrop,(array_agg(f.full_path ORDER BY (f.state='present') DESC,a.id))[1] file_path,CASE WHEN bool_or(f.state='present') THEN 'present' ELSE max(f.state) END state,b.season,b.episode,'Episode' type`
		} else {
			if len(parts) != 2 {
				return out, ErrInvalid
			}
			fields = `'season_'||m.id::text||'_'||b.season id,max(v.metadata->>'title') title,max(coalesce(v.metadata->>'year','')) item_year,'series' media_type,max(coalesce(v.metadata->>'overview','')) overview,max(coalesce(m.metadata->>'posterPath','')) poster,max(coalesce(m.metadata->>'backdropPath','')) backdrop,'' file_path,'' state,b.season,NULL::int episode,'Season' type`
			where += ` AND b.season IS NOT NULL GROUP BY m.id,b.season`
		}
	} else {
		fields = `CASE WHEN m.media_type='series' THEN 'series_'||m.id::text ELSE a.id::text END id,max(coalesce(v.metadata->>'title',regexp_replace(f.full_path,'^.*/','','g'))) title,max(coalesce(v.metadata->>'year','')) item_year,max(coalesce(m.media_type,'unknown')) media_type,max(coalesce(v.metadata->>'overview','')) overview,max(coalesce(m.metadata->>'posterPath','')) poster,max(coalesce(m.metadata->>'backdropPath','')) backdrop,CASE WHEN m.media_type='series' THEN '' ELSE max(f.full_path) END file_path,CASE WHEN m.media_type='series' THEN '' ELSE max(f.state) END state,NULL::int season,NULL::int episode,CASE WHEN m.media_type='series' THEN 'Series' ELSE 'Movie' END type`
		where += ` GROUP BY CASE WHEN m.media_type='series' THEN 'series_'||m.id::text ELSE a.id::text END,m.media_type,m.id`
		order = `title,id`
	}
	// Bounded scalar probe lookup for physical episode rows; season/root rows
	// aggregate persisted bytes and distinct episode numbers, never estimate them.
	resolutionSQL := `coalesce((SELECT CASE WHEN (video->>'width') ~ '^[0-9]+$' THEN CASE WHEN (video->>'width')::numeric>=3800 THEN '4K' WHEN (video->>'width')::numeric>=1900 THEN '1080p' WHEN (video->>'width')::numeric>=1260 THEN '720p' ELSE 'SD' END ELSE '' END FROM media_probe_results p CROSS JOIN LATERAL jsonb_array_elements(coalesce(p.result->'streams','[]'::jsonb)) video WHERE p.cloud_file_id=f.id AND video->>'type'='Video' LIMIT 1),'')`
	if strings.Contains(where, " GROUP BY") {
		fields += `,sum(f.size_bytes)::bigint catalog_bytes,count(DISTINCT (b.season,b.episode)) FILTER (WHERE b.episode IS NOT NULL)::int episode_count,string_agg(DISTINCT nullif(` + resolutionSQL + `,''),' / ') resolution`
	} else {
		fields += `,f.size_bytes::bigint catalog_bytes,NULL::int episode_count,` + resolutionSQL + ` resolution`
	}
	if strings.HasPrefix(parent, "season_") {
		fields += ",count(*)::int version_count"
	} else {
		fields += ",NULL::int version_count"
	}
	categoryExpr := categorySQLFrom(policy.Value, &args, "c.metadata")
	if category != "" {
		args = append(args, category)
		condition := fmt.Sprintf(" AND (%s)=$%d", categoryExpr, len(args))
		where = strings.Replace(where, " GROUP BY", condition+" GROUP BY", 1)
		if !strings.Contains(where, " GROUP BY") {
			where += condition
		}
	}
	if strings.Contains(where, " GROUP BY") {
		fields += ",max(" + categoryExpr + ") category_id"
	} else {
		fields += "," + categoryExpr + " category_id"
	}
	sql := `WITH entries AS(SELECT ` + fields + managedEffectiveMembers(displayKind) + where + `) `
	if err := e.DB.QueryRow(ctx, sql+`SELECT count(*) FROM entries`, args...).Scan(&out.Total); err != nil {
		return out, ErrUnavailable
	}
	if parent == "" {
		out.WorkTotal = out.Total
	} else if out.Total > 0 {
		out.WorkTotal = 1
	}
	args = append(args, out.PageSize, (out.Page-1)*out.PageSize)
	rows, err := e.DB.Query(ctx, sql+`SELECT id,title,item_year,media_type,overview,poster,backdrop,file_path,state,season,episode,type,category_id,catalog_bytes,episode_count,coalesce(resolution,''),version_count FROM entries ORDER BY `+order+fmt.Sprintf(` LIMIT $%d OFFSET $%d`, len(args)-1, len(args)), args...)
	if err != nil {
		return out, ErrUnavailable
	}
	defer rows.Close()
	for rows.Next() {
		item := Item{Source: "managed"}
		var poster, backdrop string
		if err = rows.Scan(&item.ID, &item.Title, &item.Year, &item.MediaType, &item.Overview, &poster, &backdrop, &item.FilePath, &item.State, &item.Season, &item.Episode, &item.Type, &item.CategoryID, &item.FileSize, &item.EpisodeCount, &item.Resolution, &item.VersionCount); err != nil {
			return out, ErrUnavailable
		}
		item.Category = "未分类"
		for _, c := range out.Categories {
			if c.ID == item.CategoryID {
				item.Category = c.Name
				break
			}
		}
		if safePoster.MatchString(poster) {
			item.Poster = "/api/v1/media/tmdb/image?path=" + url.QueryEscape(poster)
		}
		if safePoster.MatchString(backdrop) {
			item.Backdrop = "/api/v1/media/tmdb/image?path=" + url.QueryEscape(backdrop)
		}
		out.Items = append(out.Items, item)
	}
	if rows.Err() != nil {
		return out, ErrUnavailable
	}
	rows.Close()
	ids := []string{}
	for _, item := range out.Items {
		ids = append(ids, item.ID)
	}
	posters, err := imageedit.ManagedPrimary(ctx, e.DB, ids)
	if err != nil {
		return out, ErrUnavailable
	}
	backdrops, err := imageedit.ManagedBackdrop(ctx, e.DB, ids)
	if err != nil {
		return out, ErrUnavailable
	}
	for i := range out.Items {
		if p := posters[out.Items[i].ID]; p != "" {
			out.Items[i].Poster = p
		}
		if b := backdrops[out.Items[i].ID]; b != "" {
			out.Items[i].Backdrop = b
		}
	}
	return out, nil
}

// ListClassified is the administrator-only category-filtered view. Protocol
// repositories and external Emby browsing do not depend on this projection.
func (e Engine) ListClassified(ctx context.Context, q, kind, parent, category string, page, size int) (Page, error) {
	if len(q) > 200 || page < 1 || page > 10000 || size < 1 || size > 100 || len(category) > 210 || parent != "" && !safeID.MatchString(parent) || kind != "" && kind != "movie" && kind != "series" {
		return Page{}, ErrInvalid
	}
	return e.managed(ctx, Page{Items: []Item{}, Source: "managed", Page: page, PageSize: size, ParentID: parent}, q, kind, category)
}
