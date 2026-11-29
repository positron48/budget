package postgres

import (
	"context"
	"github.com/positron48/budget/internal/domain"
)

func (r *TransactionRepo) SetSplit(ctx context.Context, tenant, id string, version int64, parts []domain.TransactionCategoryPart) (domain.Transaction, error) {
	req := requestInContext(ctx)
	return financialWrite(ctx, r.pool, tenant, "set_transaction_split", req.Key, req.Payload, func(ctx context.Context) (domain.Transaction, error) {
		t, err := r.get(ctx, id, true)
		if err != nil {
			return t, err
		}
		if t.TenantID != tenant || t.RefundOf != "" || t.Type != domain.TransactionTypeExpense || t.Amount.MinorUnits <= 0 {
			return t, domain.ErrAssetPrecondition
		}
		if t.SplitVersion != version {
			return t, domain.ErrAssetConflict
		}
		previous := make(map[string]domain.TransactionCategoryPart, len(t.CategoryParts))
		primaryRefund := t.RefundedMinorUnits
		for _, p := range t.CategoryParts {
			previous[p.CategoryID] = p
			primaryRefund -= p.RefundedMinorUnits
		}
		remaining := t.Amount.MinorUnits
		seen := map[string]bool{t.CategoryID: true}
		for _, p := range parts {
			if seen[p.CategoryID] || p.MinorUnits <= 0 || p.MinorUnits >= remaining {
				return t, domain.ErrAssetInvalid
			}
			seen[p.CategoryID] = true
			remaining -= p.MinorUnits
			old, exists := previous[p.CategoryID]
			if p.MinorUnits < old.RefundedMinorUnits {
				return t, domain.ErrAssetPrecondition
			}
			if !exists {
				var available bool
				err = r.pool.query(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT FROM categories WHERE tenant_id=$1 AND id=$2 AND kind='expense' AND is_active)`, tenant, p.CategoryID).Scan(&available)
				if err != nil {
					return t, err
				}
				if !available {
					return t, domain.ErrAssetInvalid
				}
			}
		}
		if remaining < primaryRefund {
			return t, domain.ErrAssetPrecondition
		}
		for _, p := range previous {
			if !seen[p.CategoryID] && p.RefundedMinorUnits > 0 {
				return t, domain.ErrAssetPrecondition
			}
		}
		_, err = r.pool.query(ctx).Exec(ctx, `DELETE FROM transaction_category_parts WHERE tenant_id=$1 AND transaction_id=$2`, tenant, id)
		if err != nil {
			return t, err
		}
		if err = r.insertCategoryParts(ctx, tenant, id, parts); err != nil {
			return t, err
		}
		_, err = r.pool.query(ctx).Exec(ctx, `UPDATE transactions SET split_version=split_version+1 WHERE tenant_id=$1 AND id=$2`, tenant, id)
		if err != nil {
			return t, err
		}
		return r.get(ctx, id, false)
	})
}

func (r *TransactionRepo) insertCategoryParts(ctx context.Context, tenant, id string, parts []domain.TransactionCategoryPart) error {
	for _, p := range parts {
		_, err := r.pool.query(ctx).Exec(ctx, `INSERT INTO transaction_category_parts(tenant_id,transaction_id,category_id,amount_minor) VALUES($1,$2,$3,$4)`, tenant, id, p.CategoryID, p.MinorUnits)
		if err != nil {
			return err
		}
	}
	return nil
}

// Refund only amounts that remain in each category after earlier returns.
func refundParts(purchase domain.Transaction, credit int64, category string) ([]domain.TransactionCategoryPart, error) {
	available := purchase
	available.Amount.MinorUnits -= purchase.RefundedMinorUnits
	available.CategoryParts = make([]domain.TransactionCategoryPart, 0, len(purchase.CategoryParts))
	for _, p := range purchase.CategoryParts {
		p.MinorUnits -= p.RefundedMinorUnits
		available.CategoryParts = append(available.CategoryParts, p)
	}
	if category != "" {
		for _, p := range available.CategoryAmounts(available.Amount.MinorUnits) {
			if p.CategoryID == category && p.MinorUnits >= credit {
				if category == purchase.CategoryID {
					return nil, nil
				}
				return []domain.TransactionCategoryPart{{CategoryID: category, MinorUnits: -credit}}, nil
			}
		}
		return nil, domain.ErrAssetPrecondition
	}
	var parts []domain.TransactionCategoryPart
	for _, p := range available.CategoryAmounts(-credit) {
		if p.CategoryID != purchase.CategoryID && p.MinorUnits != 0 {
			parts = append(parts, p)
		}
	}
	return parts, nil
}
