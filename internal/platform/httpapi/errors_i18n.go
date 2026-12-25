package httpapi

import (
	"errors"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strings"
	"unicode"
)

func failOpsRequestLookup(w http.ResponseWriter, err error) {
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "task_not_found", "操作记录不存在")
		return
	}
	fail(w, 503, "tasks_unavailable", "读取操作记录失败，请稍后重试")
}

func containsCJK(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

var exactUserErrorMap = map[string]string{
	"invalid player UA policy":                                                  "播放器准入策略参数无效，请检查准入模式、规则内容或版本号后重试",
	"invalid application settings":                                              "应用设置参数无效，请检查输入范围后重试",
	"invalid media user input":                                                  "媒体用户参数无效，请检查用户名、密码或权限配置",
	"unsupported control":                                                       "不支持的传输控制操作，请刷新页面后重试",
	"only an explicitly paused upload can resume":                               "仅已手动暂停的上传任务可以恢复",
	"no matching remote task/file; explicitly confirm a restart before creating a new session": "云端未找到对应的传输任务或文件，请先核对并明确确认重新上传",
	"configure and enable qBittorrent":                                          "请先配置并启用 qBittorrent 下载器连接",
	"shared download directory is not accessible to this program":               "共享下载目录当前不可访问，请检查挂载路径与权限",
	"invalid cleanup task":                                                      "无效的清理任务参数",
	"select a verified media identity":                                          "请先选择已确认的 TMDB 媒体身份",
	"series confirmation requires a season and episode coverage":                "剧集入库确认必须填写有效的季数与集数",
	"template requires an identified title":                                     "命名模板必须包含可识别的作品标题变量",
	"series template requires season/episode":                                   "剧集命名模板必须包含季数与集数变量",
	"select 1-200 enabled PT accounts":                                          "请至少选择 1 个已启用的 PT 站点账号（最多 200 个）",
	"duplicate PT account":                                                      "所选 PT 站点账号存在重复",
	"enter a keyword up to 200 characters":                                      "请输入不超过 200 字的搜索关键词",
	"select enabled PT accounts":                                                "请选择已启用的 PT 站点账号",
	"select a movie or series identity":                                         "请先绑定有效的电影或剧集 TMDB 身份",
	"source must be search, rss, or both":                                       "订阅来源仅支持站点搜索、RSS 或两者同时启用",
	"RSS source requires an encrypted RSS URL on every selected account":        "启用 RSS 订阅前，请为所有已选站点配置有效的 RSS 地址",
	"endpoint must be an HTTP(S) URL without embedded credentials":              "服务地址必须为合法的 HTTP/HTTPS 地址且不能内嵌账号密码",
	"enabled integration requires an endpoint":                                  "启用连接前请填写有效的服务地址",
	"path must be an absolute CloudDrive2 path":                                 "路径必须为以 / 开头的 CloudDrive2 绝对路径",
	"asset changed or missing; reload before correction":                        "资产已变化、已缺失或仍在生成资料，请刷新列表后重试",
	"asset changed or output recovery still pending":                           "资产已变化或输出仍在恢复，请刷新列表后重试",
	"STRM required before identity correction":                                 "该资产还没有 STRM 输出，请先生成 STRM 再修正身份",
	"output migration preview changed or missing; preview again before confirmation": "输出迁移预览已变化，请重新预览后再确认",
	"path is outside allowed storage roots":                                     "路径超出允许的云端存储根目录范围",
}

// localizeUserError translates raw English validator messages into clear Chinese
// user messages while preserving already-localized Chinese messages verbatim.
func localizeUserError(code, message string) string {
	trimmed := strings.TrimSpace(message)
	if trimmed == "" || containsCJK(trimmed) {
		return message
	}
	if mapped, ok := exactUserErrorMap[trimmed]; ok {
		return mapped
	}
	if strings.HasPrefix(trimmed, "unsupported public setting:") {
		field := strings.TrimSpace(strings.TrimPrefix(trimmed, "unsupported public setting:"))
		return "包含不支持的公开配置字段：" + field
	}
	if strings.HasPrefix(trimmed, "unsupported secret:") {
		field := strings.TrimSpace(strings.TrimPrefix(trimmed, "unsupported secret:"))
		return "包含不支持的敏感凭据字段：" + field
	}
	switch code {
	case "invalid_player_ua":
		return "播放器准入策略参数无效，请检查准入模式、规则内容或版本号后重试"
	case "invalid_integration":
		return "连接配置参数无效，请检查地址、凭据与必填项后重试"
	case "invalid_subscription":
		return "订阅配置参数无效，请检查作品身份、站点与规则设置"
	case "transfer_control_failed":
		return "传输任务控制失败，请刷新当前状态后重试"
	case "invalid_media_request":
		return "媒体用户或权限请求参数无效，请检查输入后重试"
	}
	return message
}
