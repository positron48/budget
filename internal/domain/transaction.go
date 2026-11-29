package domain

import "time"

type TransactionType string

const (
	TransactionTypeIncome  TransactionType = "income"
	TransactionTypeExpense TransactionType = "expense"
)

type FxInfo struct {
	FromCurrency string
	ToCurrency   string
	RateDecimal  string // e.g., "92.3456"
	AsOf         time.Time
	Provider     string
}

type TransactionCategoryPart struct {
	CategoryID         string
	MinorUnits         int64
	RefundedMinorUnits int64
}

type Transaction struct {
	CategoryParts          []TransactionCategoryPart `json:",omitempty"`
	SplitVersion           int64                     `json:",omitempty"`
	RefundCategoryID       string                    `json:",omitempty"`
	ID                     string
	TenantID               string
	UserID                 string
	CategoryID             string
	Type                   TransactionType
	Amount                 Money
	BaseAmount             Money
	DisplayAmount          *Money // response-only equivalent; never persisted
	Fx                     *FxInfo
	OccurredAt             time.Time
	Comment                string
	CreatedAt              time.Time
	IsExtraordinary        bool
	AssetAccountID         string
	AssetAccountName       string `json:",omitempty"`
	UseDefaultAssetAccount bool   `json:",omitempty"`
	UsePurchaseAccount     bool   `json:",omitempty"`
	RefundOf               string
	RefundedMinorUnits     int64
	PaymentOccurrenceID    string
	RequestKey             string
}
