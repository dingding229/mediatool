package config

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"media-tool/internal/platform/logging"
	"net"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"media-tool/internal/platform/diagnostics"
	"media-tool/internal/platform/requestbudget"
)

type Config struct {
	PluginDataRoot                                           string
	PluginMaxTasks                                           int
	NativeStillsRoot                                         string
	NativeStillsMaxBytes                                     int64
	NativeStillsFrameTimeout                                 time.Duration
	NativeStillsDecodeThreads                                int
	MemberAddress, MemberPublicURL                           string
	DiagnosticsAddress                                       string
	LogDir                                                   string
	MaintenanceDir                                           string
	PasswordResetFile                                        string
	LocalBrowseRoots                                         []string
	AuthAllowedOrigins                                       []string
	HostProcDir                                              string
	LogLevel                                                 string
	Environment, Address, PublicURL, SessionKey, STRMKey     string
	SecretKey                                                string
	DatabaseURL, RedisURL, STRMOutputDir                     string
	STRMAllowedRoots                                         []string
	STRMResolverOrigins                                      []string
	CloudDriveEndpoint, CloudDriveToken                      string
	CloudDriveUsername, CloudDrivePassword, CloudDriveCAFile string
	CloudDriveRequestTimeout                                 time.Duration
	PlaybackResolveTimeout                                   time.Duration
	CloudDriveMaxListFiles                                   int
	STRMProxyFallback, STRMForceProxy, PlaybackAllowHTTP     bool
	LegacyPlaybackEnabled                                    bool
	PlaybackAllowedHosts                                     []string
	WorkerPollInterval, WorkerLease                          time.Duration
}

// Development is an explicit opt-in. Zero-value/programmatic configurations fail
// closed rather than inheriting development-only behavior.
func (c Config) Development() bool { return c.Environment == "development" }
func (c Config) RuntimeEnvironment() string {
	if c.Development() {
		return "development"
	}
	return "production"
}

func Load() (Config, error) { return FromLookup(os.LookupEnv) }
func FromLookup(lookup func(string) (string, bool)) (Config, error) {
	get := func(key, fallback string) string {
		if v, ok := lookup(key); ok {
			return strings.TrimSpace(v)
		}
		return fallback
	}
	secret := func(key string) string { value, _ := lookup(key); return value }
	c := Config{
		PluginDataRoot:   get("PLUGIN_DATA_ROOT", "/data/plugins"),
		NativeStillsRoot: get("NATIVE_STILLS_ROOT", "/data/native-media/stills"),
		MemberAddress:    get("MEMBER_ADDR", "127.0.0.1:8092"), MemberPublicURL: get("MEMBER_PUBLIC_URL", ""),
		DiagnosticsAddress: get("DIAGNOSTICS_ADDR", ""),
		LogDir:             get("APP_LOG_DIR", "./data/logs"), PasswordResetFile: get("PASSWORD_RESET_FILE", "./data/password"), LocalBrowseRoots: strings.Split(get("LOCAL_BROWSE_ROOTS", "./data"), ","),
		LogLevel:       get("LOG_LEVEL", "info"),
		HostProcDir:    get("HOST_PROC_DIR", "/proc"),
		MaintenanceDir: get("OPS_DATA_DIR", "/data/maintenance"),
		Environment:    get("APP_ENV", "production"), Address: get("APP_ADDR", "127.0.0.1:8080"),
		PublicURL: get("APP_PUBLIC_URL", "http://localhost:8080"), SessionKey: secret("SESSION_SECRET_KEY"), STRMKey: get("STRM_API_KEY", ""),
		SecretKey: secret("APP_SECRET_KEY"), DatabaseURL: get("DATABASE_URL", ""), RedisURL: get("REDIS_URL", ""), STRMOutputDir: get("STRM_OUTPUT_DIR", "./data/strm"),
		CloudDriveEndpoint: get("CLOUDDRIVE_ENDPOINT", ""), CloudDriveToken: get("CLOUDDRIVE_TOKEN", ""),
		CloudDriveUsername: get("CLOUDDRIVE_USERNAME", ""), CloudDrivePassword: secret("CLOUDDRIVE_PASSWORD"), CloudDriveCAFile: get("CLOUDDRIVE_CA_FILE", ""),
	}
	if _, err := logging.ParseLevel(c.LogLevel); err != nil {
		return c, err
	}
	if c.Environment == "" {
		c.Environment = "production"
	}
	if c.Environment != "development" && c.Environment != "production" {
		return c, errors.New("APP_ENV must be development or production")
	}
	if c.MemberAddress != "" {
		if _, _, err := net.SplitHostPort(c.MemberAddress); err != nil || c.MemberAddress == c.Address {
			return c, errors.New("MEMBER_ADDR requires a separate valid host:port")
		}
	}
	if err := diagnostics.ValidateAddress(c.DiagnosticsAddress); err != nil {
		return c, err
	}
	if c.DiagnosticsAddress != "" && (c.DiagnosticsAddress == c.Address || c.DiagnosticsAddress == c.MemberAddress) {
		return c, errors.New("DIAGNOSTICS_ADDR requires a separate address")
	}
	if c.MemberPublicURL != "" {
		u, err := url.Parse(c.MemberPublicURL)
		if err != nil || u.User != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
			return c, errors.New("MEMBER_PUBLIC_URL must be an origin")
		}
	}
	if c.Address == "" {
		return c, errors.New("APP_ADDR is required")
	}
	if c.SessionKey == "" {
		key, err := hex.DecodeString(c.SecretKey)
		if err != nil || len(key) != 32 {
			return c, errors.New("SESSION_SECRET_KEY or a valid APP_SECRET_KEY is required; run media-tool-dev init-env")
		}
		h := hmac.New(sha256.New, key)
		h.Write([]byte("media-tool:administrator-signing:v2"))
		c.SessionKey = hex.EncodeToString(h.Sum(nil))
	}
	signingKey, keyErr := hex.DecodeString(c.SessionKey)
	if keyErr != nil || len(signingKey) != 32 {
		return c, errors.New("SESSION_SECRET_KEY must be 32 bytes encoded as hexadecimal")
	}
	if len(c.STRMKey) < 32 || strings.Contains(c.STRMKey, "CHANGE_ME") {
		return c, errors.New("STRM_API_KEY must contain at least32 characters; run media-tool-dev init-env")
	}
	if c.SessionKey == c.STRMKey {
		return c, errors.New("session signing and STRM keys must differ")
	}
	if err := validURL(c.PublicURL); err != nil {
		return c, fmt.Errorf("APP_PUBLIC_URL: %w", err)
	}
	u, _ := url.Parse(c.PublicURL)
	if u.Path != "" && u.Path != "/" {
		return c, errors.New("APP_PUBLIC_URL must be an origin without a path")
	}
	if !c.Development() && u.Scheme != "https" {
		return c, errors.New("production APP_PUBLIC_URL requires https")
	}
	c.PublicURL = strings.TrimRight(c.PublicURL, "/")
	if raw := get("STRM_RESOLVER_ORIGINS", ""); raw != "" {
		parts := strings.Split(raw, ",")
		if len(parts) > 16 {
			return c, errors.New("STRM_RESOLVER_ORIGINS permits at most 16 exact origins")
		}
		seen := map[string]bool{}
		for _, part := range parts {
			origin := strings.TrimSpace(part)
			u, err := url.Parse(origin)
			if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.Path != "" || u.RawPath != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.RawFragment != "" || strings.ContainsAny(u.Host, "*\\ \t\r\n") || origin != u.Scheme+"://"+u.Host {
				return c, errors.New("STRM_RESOLVER_ORIGINS requires exact HTTP(S) origins without credentials, paths, queries, fragments or wildcards")
			}
			if u.Port() != "" {
				if _, err := net.LookupPort("tcp", u.Port()); err != nil {
					return c, errors.New("STRM_RESOLVER_ORIGINS has an invalid port")
				}
			}
			if ip := net.ParseIP(u.Hostname()); ip != nil && (ip.IsUnspecified() || ip.IsMulticast()) {
				return c, errors.New("STRM_RESOLVER_ORIGINS requires a concrete origin host")
			}
			if !seen[origin] {
				c.STRMResolverOrigins = append(c.STRMResolverOrigins, origin)
				seen[origin] = true
			}
		}
	}
	for _, raw := range strings.Split(get("AUTH_ALLOWED_ORIGINS", ""), ",") {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		if err := validURL(raw); err != nil {
			return c, fmt.Errorf("AUTH_ALLOWED_ORIGINS: %w", err)
		}
		u, _ := url.Parse(raw)
		if u.Path != "" && u.Path != "/" {
			return c, errors.New("AUTH_ALLOWED_ORIGINS must contain origins without paths")
		}
		c.AuthAllowedOrigins = append(c.AuthAllowedOrigins, strings.TrimRight(raw, "/"))
	}
	for _, r := range strings.Split(get("STRM_ALLOWED_ROOTS", "/115/Media"), ",") {
		r = strings.TrimSpace(r)
		if !strings.HasPrefix(r, "/") || strings.Contains(r, "\\") || strings.ContainsAny(r, "\x00\r\n") {
			return c, errors.New("STRM_ALLOWED_ROOTS must contain absolute cloud paths")
		}
		for _, segment := range strings.Split(r, "/") {
			if segment == ".." {
				return c, errors.New("STRM_ALLOWED_ROOTS cannot contain traversal")
			}
		}
		c.STRMAllowedRoots = append(c.STRMAllowedRoots, path.Clean(r))
	}

	var err error
	for _, flag := range []struct {
		name     string
		target   *bool
		fallback string
	}{
		{"STRM_LEGACY_KEY_ENABLED", &c.LegacyPlaybackEnabled, "true"},

		{"PLAYBACK_ALLOW_HTTP", &c.PlaybackAllowHTTP, "false"},
	} {
		*flag.target, err = strconv.ParseBool(get(flag.name, flag.fallback))
		if err != nil {
			return c, fmt.Errorf("%s must be true or false", flag.name)
		}
	}
	c.PlaybackResolveTimeout, err = time.ParseDuration(get("PLAYBACK_RESOLVE_TIMEOUT", requestbudget.DefaultResolve.String()))
	if err != nil || c.PlaybackResolveTimeout < requestbudget.MinConfiguredResolve || c.PlaybackResolveTimeout > requestbudget.MaxConfiguredResolve {
		return c, errors.New("PLAYBACK_RESOLVE_TIMEOUT must be 5s..1m")
	}
	c.NativeStillsFrameTimeout, err = time.ParseDuration(get("NATIVE_STILLS_FRAME_TIMEOUT", "45s"))
	if err != nil || c.NativeStillsFrameTimeout <= 0 || c.NativeStillsFrameTimeout > 2*time.Minute {
		return c, errors.New("NATIVE_STILLS_FRAME_TIMEOUT must be positive and <=2m")
	}
	c.NativeStillsMaxBytes, err = strconv.ParseInt(get("NATIVE_STILLS_MAX_BYTES", "2147483648"), 10, 64)
	if err != nil || c.NativeStillsMaxBytes < 1 || c.NativeStillsMaxBytes > 1<<40 {
		return c, errors.New("NATIVE_STILLS_MAX_BYTES must be 1..1099511627776")
	}
	// 0 lets ffx choose from the CPU count (at most two decoder threads).
	c.NativeStillsDecodeThreads, err = strconv.Atoi(get("NATIVE_STILLS_DECODE_THREADS", "0"))
	if err != nil || c.NativeStillsDecodeThreads < 0 || c.NativeStillsDecodeThreads > 16 {
		return c, errors.New("NATIVE_STILLS_DECODE_THREADS must be 0..16")
	}
	c.PluginMaxTasks, err = strconv.Atoi(get("PLUGIN_MAX_TASKS", "256"))
	if err != nil || c.PluginMaxTasks < 32 || c.PluginMaxTasks > 4096 {
		return c, errors.New("PLUGIN_MAX_TASKS must be 32..4096")
	}
	if !path.IsAbs(c.PluginDataRoot) || path.Clean(c.PluginDataRoot) != c.PluginDataRoot || !strings.HasSuffix(c.PluginDataRoot, "/plugins") {
		return c, errors.New("PLUGIN_DATA_ROOT must be a clean absolute plugins directory")
	}
	if !path.IsAbs(c.NativeStillsRoot) || path.Clean(c.NativeStillsRoot) != c.NativeStillsRoot || !strings.HasSuffix(c.NativeStillsRoot, "/native-media/stills") {
		return c, errors.New("NATIVE_STILLS_ROOT must be a clean absolute native-media/stills directory")
	}
	c.CloudDriveRequestTimeout, err = time.ParseDuration(get("CLOUDDRIVE_REQUEST_TIMEOUT", "10s"))
	if err != nil || c.CloudDriveRequestTimeout < 500*time.Millisecond || c.CloudDriveRequestTimeout > time.Minute {
		return c, errors.New("CLOUDDRIVE_REQUEST_TIMEOUT must be 500ms..1m")
	}
	c.CloudDriveMaxListFiles, err = strconv.Atoi(get("CLOUDDRIVE_MAX_LIST_FILES", "1000"))
	if err != nil || c.CloudDriveMaxListFiles < 1 || c.CloudDriveMaxListFiles > 10000 {
		return c, errors.New("CLOUDDRIVE_MAX_LIST_FILES must be 1..10000")
	}
	for _, host := range strings.Split(get("PLAYBACK_ALLOWED_HOSTS", ""), ",") {
		host = strings.ToLower(strings.TrimSpace(host))
		if host == "" {
			continue
		}
		raw := strings.TrimPrefix(host, "*.")
		if strings.ContainsAny(raw, "/:@?\\ \t\r\n") || (!strings.Contains(raw, ".") || strings.Contains(raw, "*")) {
			return c, errors.New("PLAYBACK_ALLOWED_HOSTS must be DNS hostnames or *.domain names")
		}
		c.PlaybackAllowedHosts = append(c.PlaybackAllowedHosts, host)
	}
	if c.CloudDriveEndpoint != "" {
		raw := c.CloudDriveEndpoint
		if !strings.Contains(raw, "://") {
			raw = "http://" + raw
		}
		if validURL(raw) != nil {
			return c, errors.New("CLOUDDRIVE_ENDPOINT must be an http(s) gRPC origin")
		}
		parsed, _ := url.Parse(raw)
		if parsed.Path != "" && parsed.Path != "/" {
			return c, errors.New("CLOUDDRIVE_ENDPOINT must not contain a path")
		}
		if parsed.Port() != "" {
			_, _, err = net.SplitHostPort(parsed.Host)
			if err != nil {
				return c, errors.New("invalid CloudDrive2 endpoint")
			}
		}
		if c.CloudDriveToken == "" && (c.CloudDriveUsername == "" || c.CloudDrivePassword == "") {
			return c, errors.New("set CLOUDDRIVE_TOKEN or both CLOUDDRIVE_USERNAME and CLOUDDRIVE_PASSWORD")
		}
	}

	c.WorkerPollInterval, err = time.ParseDuration(get("WORKER_POLL_INTERVAL", "2s"))
	if err != nil || c.WorkerPollInterval < 100*time.Millisecond {
		return c, errors.New("WORKER_POLL_INTERVAL must be >= 100ms")
	}
	c.WorkerLease, err = time.ParseDuration(get("WORKER_LEASE", "90s"))
	if err != nil || c.WorkerLease < 3*time.Second {
		return c, errors.New("WORKER_LEASE must be >= 3s")
	}
	return c, nil
}
func validURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return errors.New("expected an absolute http(s) URL without credentials, query, or fragment")
	}
	return nil
}
