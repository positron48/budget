package postgres

import (
	"context"
	"fmt"

	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/usecase/transaction"
)

// Value the filtered journal before pagination, fetching quotes only for the
// currency/day pairs that transactionfx.Converter cannot value from the row.
func (r *TransactionRepo) listByAmount(ctx context.Context, where string, args []any, target, direction string, offset, size int) ([]domain.Transaction, error) {
	query := fmt.Sprintf(`WITH matched AS (
		SELECT t.id, t.type, t.currency_code, t.amount_numeric, display.target,
		       (t.occurred_at AT TIME ZONE INTERVAL '+03:00')::date AS day,
		       CASE WHEN t.currency_code=display.target THEN t.amount_numeric
		            WHEN t.base_currency_code=display.target AND t.fx_rate IS NOT NULL THEN t.base_amount_numeric
		            WHEN t.amount_numeric=0 THEN 0 END AS known_amount
		FROM transactions t
		CROSS JOIN (SELECT COALESCE(NULLIF($%[1]d::text,''), (SELECT default_currency_code FROM tenants WHERE id=$1)) AS target) display
		WHERE %[2]s
	), fx_days AS (
		SELECT day,target,array_agg(DISTINCT currency_code) AS codes
		FROM matched WHERE known_amount IS NULL GROUP BY day,target
	), quotes AS MATERIALIZED (
		SELECT fx.day, r.from_currency_code, r.rate
		FROM fx_days fx CROSS JOIN LATERAL (`+historicalRatesSQL+`) r
	), valued AS (
		SELECT m.id, m.type, COALESCE(m.known_amount, round(m.amount_numeric*q.rate,2)) AS amount
		FROM matched m LEFT JOIN quotes q ON q.day=m.day AND q.from_currency_code=m.currency_code
	), page AS (
		SELECT id, amount, CASE WHEN type='expense' THEN -amount ELSE amount END AS signed_amount,
		       bool_or(amount IS NULL) OVER () AS missing_rate
		FROM valued ORDER BY signed_amount %[3]s, id
		OFFSET $%[4]d LIMIT $%[5]d
	)
	SELECT `+transactionColumns+`, (p.amount*100)::bigint, p.missing_rate
	FROM page p JOIN transactions t ON t.id=p.id
	ORDER BY p.signed_amount %[3]s, p.id`, len(args)+1, where, direction, len(args)+2, len(args)+3)
	rows, err := r.pool.query(ctx).Query(ctx, query, append(args, target, offset, size)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []domain.Transaction
	for rows.Next() {
		var minor *int64
		var missingRate bool
		tx, err := scanTransaction(rows, &minor, &missingRate)
		if err != nil {
			return nil, err
		}
		if missingRate {
			return nil, transaction.ErrFxRateNotFound
		}
		if target != "" {
			tx.DisplayAmount = &domain.Money{CurrencyCode: target, MinorUnits: *minor}
		}
		items = append(items, tx)
	}
	return items, rows.Err()
}
