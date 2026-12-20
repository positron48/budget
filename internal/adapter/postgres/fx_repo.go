package postgres

import (
	"context"
	"fmt"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/usecase/fximport"
)

type FxRepo struct{ pool *Pool }

func (r *FxRepo) GetAssetRates(ctx context.Context, codes []string, target string, at time.Time) ([]domain.AssetFxRate, error) {
	rows, err := r.BatchGetRates(ctx, codes, target, at)
	if err != nil {
		return nil, err
	}
	out := []domain.AssetFxRate{}
	for _, row := range rows {
		out = append(out, domain.AssetFxRate{From: row.From, To: row.To, RateDecimal: row.Rate, AsOf: row.AsOf, Provider: row.Provider})
	}
	return out, nil
}

func NewFxRepo(pool *Pool) *FxRepo { return &FxRepo{pool: pool} }

// GetRateAsOf uses the same date/provider selection as overview and batch reads.
func (r *FxRepo) GetRateAsOf(ctx context.Context, from, to string, asOf time.Time) (string, string, error) {
	rows, err := r.BatchGetRates(ctx, []string{from}, to, asOf)
	if err != nil {
		return "", "", err
	}
	if len(rows) == 0 {
		return "", "", pgx.ErrNoRows
	}
	return rows[0].Rate, rows[0].Provider, nil
}

// BudgetHistoryStart covers even old RUB operations when reports switch currency.
func (r *FxRepo) BudgetHistoryStart(ctx context.Context) (time.Time, error) {
	var earliest *time.Time
	err := r.pool.DB.QueryRow(ctx, `SELECT LEAST((SELECT MIN(occurred_at) FROM transactions), (SELECT MIN(occurred_at) FROM investment_operations WHERE status='posted'))`).Scan(&earliest)
	if err != nil || earliest == nil {
		return time.Time{}, err
	}
	return fximport.MoscowDate(*earliest), nil
}

// SaveCBRRates atomically publishes a validated import. Manual entries are untouched.
func (r *FxRepo) SaveCBRRates(ctx context.Context, quotes []fximport.Quote) error {
	codes, rates, dates := []string{}, []string{}, []time.Time{}
	seen := map[string]bool{}
	for _, q := range quotes {
		rate, ok := new(big.Rat).SetString(q.Rate)
		if len(q.Currency) != 3 || q.Currency == "RUB" || q.Date.IsZero() || !ok || rate.Sign() <= 0 {
			return fmt.Errorf("invalid CBR quote")
		}
		key := q.Currency + q.Date.Format(time.DateOnly)
		if seen[key] {
			return fmt.Errorf("duplicate CBR quote %s", key)
		}
		seen[key] = true
		codes = append(codes, q.Currency)
		rates = append(rates, q.Rate)
		dates = append(dates, q.Date)
	}
	_, err := r.pool.DB.Exec(ctx, `INSERT INTO fx_rates(from_currency_code,to_currency_code,rate,as_of,provider)
 SELECT code,'RUB',rate::numeric,day,'cbr' FROM unnest($1::text[],$2::text[],$3::date[]) AS q(code,rate,day)
 ON CONFLICT(from_currency_code,to_currency_code,as_of,provider) DO UPDATE SET rate=EXCLUDED.rate
 WHERE fx_rates.rate IS DISTINCT FROM EXCLUDED.rate`, codes, rates, dates)
	return err
}

// UpsertRate inserts or updates a rate and returns the stored row values
func (r *FxRepo) UpsertRate(ctx context.Context, from, to, rateDecimal string, asOf time.Time, provider string) (struct {
	From     string
	To       string
	Rate     string
	AsOf     time.Time
	Provider string
}, error,
) {
	var row struct {
		From     string
		To       string
		Rate     string
		AsOf     time.Time
		Provider string
	}
	err := r.pool.DB.QueryRow(ctx,
		`INSERT INTO fx_rates (from_currency_code, to_currency_code, rate, as_of, provider)
         VALUES ($1,$2,$3::numeric,$4::date,$5)
         ON CONFLICT (from_currency_code, to_currency_code, as_of, provider)
         DO UPDATE SET rate=EXCLUDED.rate
         RETURNING from_currency_code, to_currency_code, rate::text, as_of, provider`,
		from, to, rateDecimal, fximport.MoscowDate(asOf), provider,
	).Scan(&row.From, &row.To, &row.Rate, &row.AsOf, &row.Provider)
	return row, err
}

// historicalRatesSQL resolves one FX calendar day. The outer fx row supplies codes, target and day.
const historicalRatesSQL = `WITH bases AS (
 SELECT DISTINCT ON (from_currency_code) from_currency_code AS code, rate, as_of
 FROM fx_rates WHERE provider='cbr' AND to_currency_code='RUB' AND as_of <= fx.day
 AND (from_currency_code = ANY(fx.codes) OR from_currency_code=fx.target) AND rate > 0
 ORDER BY from_currency_code, as_of DESC
), rub_bases AS (
 SELECT * FROM bases UNION ALL SELECT 'RUB',1::numeric,fx.day
), candidates AS (
 SELECT from_currency_code,to_currency_code,rate,as_of,provider
 FROM fx_rates WHERE from_currency_code=ANY(fx.codes) AND to_currency_code=fx.target AND as_of <= fx.day AND rate > 0
 UNION ALL
 SELECT a.code,fx.target,round(a.rate/b.rate,8),LEAST(a.as_of,b.as_of),'cbr'
 FROM rub_bases a CROSS JOIN rub_bases b WHERE a.code=ANY(fx.codes) AND b.code=fx.target
 UNION ALL
 SELECT fx.target,fx.target,1::numeric,fx.day,'identity' WHERE fx.target=ANY(fx.codes)
)
SELECT DISTINCT ON (from_currency_code) from_currency_code,to_currency_code,rate,as_of,provider
FROM candidates WHERE rate > 0
ORDER BY from_currency_code,as_of DESC,(provider='identity') DESC,(provider='manual') DESC,provider`

// BatchGetRates returns nearest rates for multiple source currencies to the same target as of date
func (r *FxRepo) BatchGetRates(ctx context.Context, fromCurrencies []string, to string, asOf time.Time) ([]struct {
	From     string
	To       string
	Rate     string
	AsOf     time.Time
	Provider string
}, error,
) {
	rows, err := r.pool.query(ctx).Query(ctx,
		`SELECT r.from_currency_code,r.to_currency_code,r.rate::text,r.as_of,r.provider
		 FROM (SELECT $1::varchar[] AS codes, $2::varchar AS target, $3::date AS day) fx
		 CROSS JOIN LATERAL (`+historicalRatesSQL+`) r`,
		fromCurrencies, to, fximport.MoscowDate(asOf),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []struct {
		From     string
		To       string
		Rate     string
		AsOf     time.Time
		Provider string
	}
	for rows.Next() {
		var row struct {
			From     string
			To       string
			Rate     string
			AsOf     time.Time
			Provider string
		}
		if err := rows.Scan(&row.From, &row.To, &row.Rate, &row.AsOf, &row.Provider); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}
