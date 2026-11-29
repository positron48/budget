package domain

import "math/big"

// CategoryAmounts divides an already valued transaction. Rounding cumulative shares
// keeps category totals equal to the journal total, even for small FX conversions.
func (t Transaction) CategoryAmounts(value int64) []TransactionCategoryPart {
	parts := make([]TransactionCategoryPart, 0, len(t.CategoryParts)+1)
	var originalSum, allocated int64
	for _, part := range t.CategoryParts {
		originalSum += part.MinorUnits
		cumulative := originalSum
		if value != t.Amount.MinorUnits {
			n := new(big.Int).Mul(big.NewInt(originalSum), big.NewInt(value))
			d := big.NewInt(t.Amount.MinorUnits)
			sign := n.Sign() * d.Sign()
			d.Abs(d)
			n.Abs(n).Add(n, new(big.Int).Quo(new(big.Int).Set(d), big.NewInt(2)))
			cumulative = n.Quo(n, d).Int64()
			if sign < 0 {
				cumulative = -cumulative
			}
		}
		parts = append(parts, TransactionCategoryPart{CategoryID: part.CategoryID, MinorUnits: cumulative - allocated})
		allocated = cumulative
	}
	return append(parts, TransactionCategoryPart{CategoryID: t.CategoryID, MinorUnits: value - allocated})
}
