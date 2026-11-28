package postgres

import (
	"context"

	"github.com/positron48/budget/internal/domain"
)

func (r *AssetRepo) ListTransactionAccounts(ctx context.Context, tenant, user string) ([]domain.TransactionAccountOption, error) {
	rows, err := r.pool.query(ctx).Query(ctx, `
		SELECT DISTINCT a.id, a.name, s.currency_code, d.account_id IS NOT NULL AS is_default
		FROM asset_accounts a
		JOIN asset_snapshots s ON s.tenant_id=a.tenant_id AND s.account_id=a.id
		LEFT JOIN default_transaction_accounts d ON d.tenant_id=a.tenant_id AND d.user_id=$2
		  AND d.account_id=a.id AND d.currency_code=s.currency_code
		WHERE a.tenant_id=$1 AND NOT a.archived AND a.kind IN ('cash','bank','deposit')
		ORDER BY s.currency_code, a.name, a.id`, tenant, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var options []domain.TransactionAccountOption
	for rows.Next() {
		var a domain.TransactionAccountOption
		if err := rows.Scan(&a.AccountID, &a.Name, &a.CurrencyCode, &a.IsDefault); err != nil {
			return nil, err
		}
		options = append(options, a)
	}
	return options, rows.Err()
}

func (r *AssetRepo) SetDefaultTransactionAccount(ctx context.Context, tenant, user, currency, accountID string) error {
	_, err := financialWrite(ctx, r.pool, tenant, "set_default_transaction_account", "", nil, func(ctx context.Context) (bool, error) {
		if accountID == "" {
			_, err := r.pool.query(ctx).Exec(ctx, `DELETE FROM default_transaction_accounts WHERE tenant_id=$1 AND user_id=$2 AND currency_code=$3`, tenant, user, currency)
			return true, err
		}
		if _, err := validateAssetLeg(ctx, r.pool, tenant, accountID, currency, true); err != nil {
			return false, err
		}
		_, err := r.pool.query(ctx).Exec(ctx, `INSERT INTO default_transaction_accounts(tenant_id,user_id,currency_code,account_id)
		    VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,user_id,currency_code) DO UPDATE SET account_id=EXCLUDED.account_id`, tenant, user, currency, accountID)
		return true, err
	})
	return err
}
