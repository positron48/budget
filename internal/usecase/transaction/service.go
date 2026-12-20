package transaction

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/pkg/ctxutil"
	"github.com/positron48/budget/internal/usecase/transactionfx"
)

var (
	ErrFxRateNotFound  = errors.New("fx rate not found")
	ErrInvalidCategory = errors.New("invalid category")
	ErrTypeMismatch    = errors.New("transaction type does not match category kind")
)

type TxRepo interface {
	SetSplit(context.Context, string, string, int64, []domain.TransactionCategoryPart) (domain.Transaction, error)
	Edit(ctx context.Context, id string, apply func(context.Context, *domain.Transaction) error) (domain.Transaction, error)
	Create(ctx context.Context, tx domain.Transaction) (domain.Transaction, error)
	Update(ctx context.Context, tx domain.Transaction) (domain.Transaction, error)
	Delete(ctx context.Context, id string) error
	Get(ctx context.Context, id string) (domain.Transaction, error)
	// Amount-sorted pages include the DisplayAmount used for sorting when a target is requested.
	List(ctx context.Context, tenantID string, filter ListFilter) ([]domain.Transaction, int64, error)
	Totals(ctx context.Context, tenantID string, filter ListFilter) (totalIncomeMinor int64, totalExpenseMinor int64, baseCurrency string, err error)
	GetDateRange(ctx context.Context, tenantID string) (earliest, latest time.Time, err error)
}

type FxRepo interface {
	GetRateAsOf(ctx context.Context, from, to string, asOf time.Time) (rateDecimal string, provider string, err error)
}

type TenantRepo interface {
	GetByID(ctx context.Context, id string) (domain.Tenant, error)
}

type CategoryRepo interface {
	Get(ctx context.Context, id string) (domain.Category, error)
}

type ListFilter struct {
	TargetCurrencyCode   string // response valuation; does not filter original currency
	From                 *time.Time
	To                   *time.Time
	CategoryIDs          []string
	Type                 *domain.TransactionType
	MinMinorUnits        *int64
	MaxMinorUnits        *int64
	CurrencyCode         *string
	Search               *string
	ExcludeExtraordinary bool
	Page                 int
	PageSize             int
	Sort                 string // e.g. "occurred_at desc", "amount_numeric asc", "comment asc"
}

// AmountSortDirection selects the signed journal amount in the display currency,
// or the tenant currency when the client omits the display currency.
func (f ListFilter) AmountSortDirection() string {
	switch strings.ToLower(f.Sort) {
	case "amount_numeric", "amount_numeric asc":
		return "ASC"
	case "amount_numeric desc":
		return "DESC"
	default:
		return ""
	}
}

type Service struct {
	txs     TxRepo
	fx      FxRepo
	tenants TenantRepo
	cats    CategoryRepo
}

func NewService(txs TxRepo, fx FxRepo, tenants TenantRepo, cats CategoryRepo) *Service {
	return &Service{txs: txs, fx: fx, tenants: tenants, cats: cats}
}

// ComputeBaseAmount converts original amount to tenant base currency on occurred date
func (s *Service) ComputeBaseAmount(ctx context.Context, tenantID string, amount domain.Money, occurredAt time.Time) (base domain.Money, fx *domain.FxInfo, err error) {
	tenant, err := s.tenants.GetByID(ctx, tenantID)
	if err != nil {
		return domain.Money{}, nil, err
	}
	if amount.CurrencyCode == tenant.DefaultCurrencyCode {
		return amount, nil, nil
	}
	rateDec, provider, err := s.fx.GetRateAsOf(ctx, amount.CurrencyCode, tenant.DefaultCurrencyCode, occurredAt)
	if err != nil {
		return domain.Money{}, nil, ErrFxRateNotFound
	}
	// Note: вычисление по десятичной строке будет делаться в репозитории с NUMERIC, здесь заполним только FxInfo
	fx = &domain.FxInfo{FromCurrency: amount.CurrencyCode, ToCurrency: tenant.DefaultCurrencyCode, RateDecimal: rateDec, AsOf: occurredAt, Provider: provider}
	// base.MajorUnits вычислит repo при записи; в usecase хранится исходная модель
	return domain.Money{CurrencyCode: tenant.DefaultCurrencyCode, MinorUnits: amount.MinorUnits}, fx, nil
}

// CRUD and query operations delegate to repository layer
func (s *Service) Create(ctx context.Context, tx domain.Transaction) (domain.Transaction, error) {
	return s.txs.Create(ctx, tx)
}

func (s *Service) Update(ctx context.Context, tx domain.Transaction) (domain.Transaction, error) {
	if err := s.validateUpdate(ctx, &tx, true); err != nil {
		return domain.Transaction{}, err
	}
	return s.txs.Update(ctx, tx)
}

func (s *Service) Edit(ctx context.Context, id string, patch func(*domain.Transaction) error, recalculate bool) (domain.Transaction, error) {
	return s.txs.Edit(ctx, id, func(ctx context.Context, tx *domain.Transaction) error {
		if err := patch(tx); err != nil {
			return err
		}
		return s.validateUpdate(ctx, tx, recalculate)
	})
}

func (s *Service) validateUpdate(ctx context.Context, tx *domain.Transaction, recalculate bool) error {
	cat, err := s.cats.Get(ctx, tx.CategoryID)
	if err != nil || cat.TenantID != tx.TenantID {
		return ErrInvalidCategory
	}
	if (cat.Kind == domain.CategoryKindIncome && tx.Type != domain.TransactionTypeIncome) || (cat.Kind == domain.CategoryKindExpense && tx.Type != domain.TransactionTypeExpense) {
		return ErrTypeMismatch
	}
	if recalculate {
		base, fx, err := s.ComputeBaseAmount(ctx, tx.TenantID, tx.Amount, tx.OccurredAt)
		if err != nil {
			return err
		}
		tx.BaseAmount, tx.Fx = base, fx
	}
	return nil
}

func (s *Service) Delete(ctx context.Context, id string) error {
	return s.txs.Delete(ctx, id)
}

func (s *Service) Get(ctx context.Context, id string) (domain.Transaction, error) {
	return s.txs.Get(ctx, id)
}

func (s *Service) List(ctx context.Context, tenantID string, filter ListFilter) ([]domain.Transaction, int64, error) {
	items, total, err := s.txs.List(ctx, tenantID, filter)
	if err != nil || filter.TargetCurrencyCode == "" || filter.AmountSortDirection() != "" {
		return items, total, err
	}
	converter := transactionfx.New(s.fx)
	if err := converter.Prepare(ctx, items, filter.TargetCurrencyCode); err != nil {
		return nil, 0, err
	}
	for i := range items {
		amount, e := converter.Convert(ctx, items[i], filter.TargetCurrencyCode)
		if e != nil {
			return nil, 0, e
		}
		items[i].DisplayAmount = &amount
	}
	return items, total, nil
}

// Totals values every matching operation in TargetCurrencyCode, ignoring pagination.
// Empty target retains the stored base-currency totals for existing clients.
func (s *Service) Totals(ctx context.Context, tenantID string, filter ListFilter) (domain.Money, domain.Money, error) {
	tenant, err := s.tenants.GetByID(ctx, tenantID)
	if err != nil {
		return domain.Money{}, domain.Money{}, err
	}
	var inc, exp int64
	var baseCurrency string
	if filter.TargetCurrencyCode != "" {
		inc, exp, baseCurrency, err = SumTransactionPages(ctx, s.txs, s.fx, tenantID, filter)
	} else {
		inc, exp, baseCurrency, err = s.txs.Totals(ctx, tenantID, filter)
	}
	if err != nil {
		return domain.Money{}, domain.Money{}, err
	}
	// fall back to tenant base currency if repo did not return it
	if baseCurrency == "" {
		baseCurrency = tenant.DefaultCurrencyCode
	}
	return domain.Money{CurrencyCode: baseCurrency, MinorUnits: inc}, domain.Money{CurrencyCode: baseCurrency, MinorUnits: exp}, nil
}

// SumTransactionPages totals matching category shares using either stored base amounts
// or the requested historical display currency. Each receipt is valued once.
func SumTransactionPages(ctx context.Context, repo TxRepo, fx FxRepo, tenantID string, filter ListFilter) (int64, int64, string, error) {
	target := filter.TargetCurrencyCode
	currency := target
	converter := transactionfx.New(fx)
	filter.TargetCurrencyCode = ""
	filter.Page, filter.PageSize, filter.Sort = 1, 500, ""
	var income, expense int64
	for {
		items, total, err := repo.List(ctx, tenantID, filter)
		if err != nil {
			return 0, 0, "", err
		}
		if target != "" {
			if err := converter.Prepare(ctx, items, target); err != nil {
				return 0, 0, "", err
			}
		}
		for _, tx := range items {
			amount := tx.BaseAmount
			if target == "" {
				currency = max(currency, amount.CurrencyCode)
			} else if amount, err = converter.Convert(ctx, tx, target); err != nil {
				return 0, 0, "", err
			}
			minor := amount.MinorUnits
			if len(filter.CategoryIDs) > 0 {
				minor = 0
				for _, part := range tx.CategoryAmounts(amount.MinorUnits) {
					if slices.Contains(filter.CategoryIDs, part.CategoryID) {
						minor += part.MinorUnits
					}
				}
			}
			switch tx.Type {
			case domain.TransactionTypeIncome:
				income, err = transactionfx.Add(income, minor)
			case domain.TransactionTypeExpense:
				expense, err = transactionfx.Add(expense, minor)
			}
			if err != nil {
				return 0, 0, "", err
			}
		}
		if len(items) == 0 || int64(filter.Page*filter.PageSize) >= total {
			return income, expense, currency, nil
		}
		filter.Page++
	}
}

// High-level API used by controller (business rules live here)
func (s *Service) CreateForUser(ctx context.Context, tenantID, userID string, txType domain.TransactionType, categoryID string, amount domain.Money, occurredAt time.Time, comment string, isExtraordinary bool) (domain.Transaction, error) {
	// validate category
	cat, err := s.cats.Get(ctx, categoryID)
	if err != nil || cat.TenantID != tenantID {
		return domain.Transaction{}, ErrInvalidCategory
	}
	if (cat.Kind == domain.CategoryKindIncome && txType != domain.TransactionTypeIncome) || (cat.Kind == domain.CategoryKindExpense && txType != domain.TransactionTypeExpense) {
		return domain.Transaction{}, ErrTypeMismatch
	}
	base, fx, err := s.ComputeBaseAmount(ctx, tenantID, amount, occurredAt)
	if err != nil {
		return domain.Transaction{}, err
	}
	tx := domain.Transaction{
		TenantID:               tenantID,
		UserID:                 userID,
		CategoryID:             categoryID,
		Type:                   txType,
		Amount:                 amount,
		BaseAmount:             base,
		Fx:                     fx,
		OccurredAt:             occurredAt,
		Comment:                comment,
		IsExtraordinary:        isExtraordinary,
		AssetAccountID:         ctxutil.AssetAccountFromContext(ctx),
		UseDefaultAssetAccount: ctxutil.UsesDefaultAssetAccount(ctx),
		RequestKey:             ctxutil.FinancialRequestFromContext(ctx).Key,
	}
	return s.txs.Create(ctx, tx)
}

// GetDateRange returns the earliest and latest transaction dates for a tenant
func (s *Service) GetDateRange(ctx context.Context, tenantID string) (earliest, latest time.Time, err error) {
	return s.txs.GetDateRange(ctx, tenantID)
}

// PurchaseRefund stores a credit as a negative expense in the original category.
// The repository rechecks the remaining amount while holding the financial write lock.
func (s *Service) PurchaseRefund(ctx context.Context, tenant, user, purchaseID string, amount domain.Money, at time.Time, account *string, category string) (domain.Transaction, error) {
	var empty domain.Transaction
	if amount.MinorUnits <= 0 || at.IsZero() || at.After(time.Now()) || purchaseID == "" {
		return empty, domain.ErrAssetInvalid
	}
	purchase, err := s.txs.Get(ctx, purchaseID)
	if err != nil {
		return empty, err
	}
	if purchase.TenantID != tenant || purchase.Type != domain.TransactionTypeExpense || purchase.RefundOf != "" || purchase.Amount.CurrencyCode != amount.CurrencyCode {
		return empty, domain.ErrAssetPrecondition
	}
	destination := purchase.AssetAccountID
	if account != nil {
		destination = *account
	}
	amount.MinorUnits = -amount.MinorUnits
	base, fx, err := s.ComputeBaseAmount(ctx, tenant, amount, at)
	if err != nil {
		return empty, err
	}
	return s.txs.Create(ctx, domain.Transaction{
		TenantID: tenant, UserID: user, Type: domain.TransactionTypeExpense, CategoryID: purchase.CategoryID,
		IsExtraordinary: purchase.IsExtraordinary, RefundOf: purchaseID, Amount: amount, BaseAmount: base,
		Fx: fx, OccurredAt: at, Comment: purchase.Comment, AssetAccountID: destination, UsePurchaseAccount: account == nil, RefundCategoryID: category,
	})
}

func (s *Service) SetSplit(ctx context.Context, tenant, id string, version int64, parts []domain.TransactionCategoryPart) (domain.Transaction, error) {
	return s.txs.SetSplit(ctx, tenant, id, version, parts)
}
