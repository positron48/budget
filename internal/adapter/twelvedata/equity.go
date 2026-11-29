package twelvedata

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	md "github.com/positron48/budget/internal/usecase/marketdata"
)

// EquityListing must come from a confirmed instrument mapping, not ticker search.
// Supports USD common shares/REITs on NYSE and Nasdaq, and ARCX ETFs.
type EquityListing struct {
	Symbol, Exchange, MIC string
}

// ID belongs to Twelve Data, never a reused broker UID. Exchange and MIC are
// part of the identity so equal tickers on different listings cannot collide.
func (l EquityListing) ID() string {
	return uuid.NewSHA1(uuid.NameSpaceURL, []byte("https://api.twelvedata.com/equities/"+l.Exchange+"/"+l.MIC+"/"+l.Symbol)).String()
}

type EquityBar struct {
	Bar
	Volume       string `json:"volume"`
	QualityIssue string `json:"quality_issue,omitempty"`
}

type EquityMeta struct {
	Symbol   string `json:"symbol"`
	Interval string `json:"interval"`
	Currency string `json:"currency"`
	Exchange string `json:"exchange"`
	MIC      string `json:"mic_code"`
	Timezone string `json:"exchange_timezone"`
	Type     string `json:"type"`
}

// NYSE is the provider exchange name for both XNYS stocks and ARCX ETFs.
// MIC and the returned security type must agree; no ticker-only substitution.
func (l EquityListing) matchesType(kind string) bool {
	if l.Exchange == "NYSE" && l.MIC == "ARCX" {
		return kind == "ETF"
	}
	return kind == "Common Stock" || kind == "REIT"
}

// EquityAudit retains exchange session dates, not UTC opening/publication times.
// Adjustment records the request contract; the API does not echo it in metadata.
type EquityAudit struct {
	Source      string      `json:"source"`
	Adjustment  string      `json:"adjustment"`
	From        string      `json:"from"`
	To          string      `json:"to"`
	RetrievedAt time.Time   `json:"retrieved_at"`
	BodySHA256  string      `json:"body_sha256"`
	Meta        EquityMeta  `json:"meta"`
	Bars        []EquityBar `json:"bars"`
}

var equitySymbol = regexp.MustCompile(`^[A-Z][A-Z0-9.-]{0,19}$`)

func equityWindow(listing EquityListing, from, to string, now time.Time) (time.Time, time.Time, error) {
	a, e1 := time.Parse(time.DateOnly, from)
	b, e2 := time.Parse(time.DateOnly, to)
	venue := listing.Exchange == "NASDAQ" && listing.MIC == "XNGS" || listing.Exchange == "NYSE" && (listing.MIC == "XNYS" || listing.MIC == "ARCX")
	// Only completed exchange dates. Missing end-of-day bars remain gaps;
	// receiving an older bar does not prove a newer session is available.
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		return a, b, errors.New("US exchange timezone unavailable")
	}
	local := now.In(loc)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
	if !venue || !equitySymbol.MatchString(listing.Symbol) || e1 != nil || e2 != nil || a.Year() < 1900 || a.After(b) || !b.Before(today) || b.Sub(a) > 3660*24*time.Hour {
		return a, b, errors.New("invalid listing or closed equity date range")
	}
	return a, b, nil
}

// EquityHistory always explicitly disables split and dividend adjustment.
// Daily timezone parameters do not change the exchange session date. The end
// boundary is padded by one day, then filtered, to include the requested day.
// https://twelvedata.com/docs/mcp
func (c *Client) EquityHistory(ctx context.Context, listing EquityListing, from, to string) (EquityAudit, error) {
	now := time.Now().UTC()
	_, last, err := equityWindow(listing, from, to, now)
	if err != nil {
		return EquityAudit{}, err
	}
	u, err := url.Parse(c.baseURL)
	if err != nil {
		return EquityAudit{}, errors.New("invalid equity endpoint")
	}
	u.RawQuery = url.Values{"symbol": {listing.Symbol}, "exchange": {listing.Exchange}, "interval": {"1day"}, "start_date": {from}, "end_date": {last.AddDate(0, 0, 1).Format(time.DateOnly)}, "outputsize": {"5000"}, "dp": {"9"}, "order": {"ASC"}, "adjust": {"none"}, "format": {"JSON"}}.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return EquityAudit{}, errors.New("cannot build equity request")
	}
	req.Header.Set("Authorization", "apikey "+c.token)
	// Raw multi-year equity history can take longer than the small FX audit
	// requests. Keep the caller context and a bounded per-request deadline.
	httpClient := *c.http
	httpClient.Timeout = time.Minute
	if c.requestGate != nil {
		if err := c.requestGate(ctx); err != nil {
			return EquityAudit{}, err
		}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		slog.Warn("Twelve Data equity request failed", "timeout", errors.Is(err, context.DeadlineExceeded))
		return EquityAudit{}, errors.New("twelve data equity request failed")
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		slog.Warn("Twelve Data equity HTTP failure", "status", resp.StatusCode)
		e := providerResponseError(resp.StatusCode, resp.Header.Get("Retry-After"))
		if resp.StatusCode == 429 && c.requestBackoff != nil {
			if failure := c.requestBackoff(ctx, e.delay); failure != nil {
				return EquityAudit{}, failure
			}
		}
		return EquityAudit{}, e
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
	if err != nil {
		slog.Warn("Twelve Data equity response interrupted", "timeout", errors.Is(err, context.DeadlineExceeded))
		return EquityAudit{}, errors.New("equity response read failed")
	}
	if len(body) > maxBody {
		return EquityAudit{}, errors.New("oversized equity response")
	}
	audit, failure := parseEquity(body, listing, from, to, now)
	if failure != nil {
		// parseEquity returns fixed validation reasons or a numeric provider status.
		// Request URLs, response bodies and database gate errors can contain private data.
		slog.Warn("Twelve Data equity response rejected", "reason", failure.Error())
		var rejected responseError
		if errors.As(failure, &rejected) && rejected.status == 429 && c.requestBackoff != nil {
			if e := c.requestBackoff(ctx, rejected.delay); e != nil {
				return EquityAudit{}, e
			}
		}
	}
	return audit, failure
}

// parseEquity is intentionally private: arbitrary adjusted JSON cannot be
// presented through the public API as an unadjusted provider response.
func parseEquity(body []byte, listing EquityListing, from, to string, now time.Time) (EquityAudit, error) {
	first, last, err := equityWindow(listing, from, to, now)
	if err != nil {
		return EquityAudit{}, err
	}
	var payload struct {
		Meta    EquityMeta  `json:"meta"`
		Values  []EquityBar `json:"values"`
		Status  string      `json:"status"`
		Code    int         `json:"code"`
		Message string      `json:"message"`
	}
	if len(body) <= maxBody && json.Unmarshal(body, &payload) == nil && payload.Status != "ok" && payload.Code >= 400 && payload.Code <= 599 {
		rejected := providerResponseError(payload.Code, "")
		if payload.Code == 429 && strings.Contains(strings.ToLower(payload.Message), "daily") {
			rejected.delay = now.UTC().Truncate(24 * time.Hour).Add(24 * time.Hour).Sub(now)
		}
		return EquityAudit{}, rejected
	}
	if len(body) > maxBody || json.Unmarshal(body, &payload) != nil || payload.Status != "ok" {
		return EquityAudit{}, errors.New("invalid equity response status or JSON")
	}
	m := payload.Meta
	if m.Symbol != listing.Symbol || m.Exchange != listing.Exchange || m.MIC != listing.MIC || m.Interval != "1day" || m.Currency != "USD" || !listing.matchesType(m.Type) || m.Timezone != "America/New_York" {
		return EquityAudit{}, errors.New("equity response listing mismatch")
	}
	if len(payload.Values) == 0 || len(payload.Values) > 5000 {
		return EquityAudit{}, errors.New("empty or oversized equity series")
	}
	seen := map[string]bool{}
	bars := make([]EquityBar, 0, len(payload.Values))
	for _, b := range payload.Values {
		day, e := time.Parse(time.DateOnly, b.Date)
		if e != nil || day.Before(first) || day.After(last.AddDate(0, 0, 1)) || seen[b.Date] {
			return EquityAudit{}, errors.New("duplicate or out-of-range equity date")
		}
		seen[b.Date] = true
		o, e1 := price(b.Open)
		h, e2 := price(b.High)
		l, e3 := price(b.Low)
		closePrice, e4 := price(b.Close)
		if e1 != nil || e2 != nil || e3 != nil || e4 != nil {
			return EquityAudit{}, errors.New("invalid exact equity price")
		}
		if h.Cmp(l) < 0 || h.Cmp(o) < 0 || h.Cmp(closePrice) < 0 || l.Cmp(o) > 0 || l.Cmp(closePrice) > 0 {
			b.QualityIssue = "provider_ohlc_conflict"
		}
		if !day.After(last) {
			// Normalize verifies exact precision and the provider volume too.
			if _, err := equityObservation(listing.ID(), b); err != nil {
				return EquityAudit{}, errors.New("invalid equity candle precision or volume")
			}
			bars = append(bars, b)
		}
	}
	if len(bars) == 0 {
		return EquityAudit{}, errors.New("no equity bars within requested range")
	}
	sort.Slice(bars, func(i, j int) bool { return bars[i].Date < bars[j].Date })
	hash := sha256.Sum256(body)
	return EquityAudit{Source: "twelvedata", Adjustment: "none", From: from, To: to, RetrievedAt: now, BodySHA256: hex.EncodeToString(hash[:]), Meta: m, Bars: bars}, nil
}

func equityObservation(id string, b EquityBar) (md.Observation, error) {
	day, err := time.Parse(time.DateOnly, b.Date)
	if err != nil {
		return md.Observation{}, err
	}
	// At is the logical exchange session date on a UTC date axis, not an
	// exchange opening instant. Only the explicit retrospective daily policy
	// may use these observations; their close is eligible from the next UTC day.
	return md.Normalize(md.Observation{InstrumentID: id, Kind: "daily_candle", At: day, SourceKind: "exchange", Currency: "USD", PriceUnit: "currency_per_unit", Adjustment: "unadjusted", Price: b.Close, Open: b.Open, High: b.High, Low: b.Low, Volume: b.Volume, Complete: true, QualityIssue: b.QualityIssue})
}

// LoadEquityHistory returns cache-ready evidence from this client's raw-mode
// request. It does not accept arbitrary caller-supplied adjusted audit JSON.
func (c *Client) LoadEquityHistory(ctx context.Context, listing EquityListing, from, to string) (EquityAudit, []md.Observation, error) {
	audit, err := c.EquityHistory(ctx, listing, from, to)
	if err != nil {
		return EquityAudit{}, nil, err
	}
	observations := make([]md.Observation, 0, len(audit.Bars))
	for _, bar := range audit.Bars {
		o, err := equityObservation(listing.ID(), bar)
		if err != nil {
			return EquityAudit{}, nil, errors.New("invalid equity observation")
		}
		observations = append(observations, o)
	}
	return audit, observations, nil
}
