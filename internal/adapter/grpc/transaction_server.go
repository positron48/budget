//go:build !ignore
// +build !ignore

package grpcadapter

import (
	"context"
	"time"

	budgetv1 "github.com/positron48/budget/gen/go/budget/v1"
	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/pkg/ctxutil"
	txusecase "github.com/positron48/budget/internal/usecase/transaction"
	"google.golang.org/protobuf/types/known/fieldmaskpb"
	"google.golang.org/protobuf/types/known/timestamppb"
)

type TransactionServer struct {
	budgetv1.UnimplementedTransactionServiceServer
	svc transactionService
}

type transactionService interface {
	SetSplit(context.Context, string, string, int64, []domain.TransactionCategoryPart) (domain.Transaction, error)
	PurchaseRefund(context.Context, string, string, string, domain.Money, time.Time, *string, string) (domain.Transaction, error)
	Edit(ctx context.Context, id string, patch func(*domain.Transaction) error, recalculate bool) (domain.Transaction, error)

	Delete(ctx context.Context, id string) error
	Get(ctx context.Context, id string) (domain.Transaction, error)
	List(ctx context.Context, tenantID string, filter txusecase.ListFilter) ([]domain.Transaction, int64, error)
	Totals(ctx context.Context, tenantID string, filter txusecase.ListFilter) (domain.Money, domain.Money, error)
	CreateForUser(ctx context.Context, tenantID, userID string, txType domain.TransactionType, categoryID string, amount domain.Money, occurredAt time.Time, comment string, isExtraordinary bool) (domain.Transaction, error)
}

func NewTransactionServer(svc transactionService) *TransactionServer {
	return &TransactionServer{svc: svc}
}

func (s *TransactionServer) CreateTransaction(ctx context.Context, req *budgetv1.CreateTransactionRequest) (*budgetv1.CreateTransactionResponse, error) {
	ctx = ctxutil.WithAssetAccount(ctx, req.GetAssetAccountId())
	if req.GetUseDefaultAssetAccount() {
		ctx = ctxutil.WithDefaultAssetAccount(ctx)
	}
	ctx = ctxutil.WithFinancialRequest(ctx, req.GetRequestKey(), req)
	tenantID, _ := ctxutil.TenantIDFromContext(ctx)
	userID, _ := ctxutil.UserIDFromContext(ctx)
	if req.GetCategoryId() == "" {
		return nil, invalidArg("category_id is required")
	}
	if req.GetAmount() == nil || req.GetAmount().GetCurrencyCode() == "" {
		return nil, invalidArg("amount.currency_code is required")
	}
	amount := domain.Money{CurrencyCode: req.GetAmount().GetCurrencyCode(), MinorUnits: req.GetAmount().GetMinorUnits()}
	occurredAt := time.Now()
	if req.GetOccurredAt() != nil {
		occurredAt = req.GetOccurredAt().AsTime()
	}
	created, err := s.svc.CreateForUser(ctx, tenantID, userID, mapTxType(req.GetType()), req.GetCategoryId(), amount, occurredAt, req.GetComment(), req.GetIsExtraordinary())
	if err != nil {
		return nil, mapError(err)
	}
	return &budgetv1.CreateTransactionResponse{Transaction: toProtoTx(created)}, nil
}

func (s *TransactionServer) SetTransactionSplit(ctx context.Context, req *budgetv1.SetTransactionSplitRequest) (*budgetv1.SetTransactionSplitResponse, error) {
	tenant, _, err := assetContext(ctx)
	if err != nil {
		return nil, err
	}
	if err = assetID(req.GetId()); err != nil {
		return nil, err
	}
	if req.RequestKey == "" || req.ExpectedVersion < 0 {
		return nil, invalidArg("request_key and a nonnegative version are required")
	}
	parts := make([]domain.TransactionCategoryPart, 0, len(req.CategoryParts))
	for _, p := range req.CategoryParts {
		if err = assetID(p.GetCategoryId()); err != nil {
			return nil, err
		}
		parts = append(parts, domain.TransactionCategoryPart{CategoryID: p.CategoryId, MinorUnits: p.MinorUnits})
	}
	ctx = ctxutil.WithFinancialRequest(ctx, req.RequestKey, req)
	t, err := s.svc.SetSplit(ctx, tenant, req.Id, req.ExpectedVersion, parts)
	if err != nil {
		return nil, mapError(err)
	}
	return &budgetv1.SetTransactionSplitResponse{Transaction: toProtoTx(t)}, nil
}

func (s *TransactionServer) CreatePurchaseRefund(ctx context.Context, req *budgetv1.CreatePurchaseRefundRequest) (*budgetv1.CreatePurchaseRefundResponse, error) {
	tenant, user, err := assetContext(ctx)
	if err != nil {
		return nil, err
	}
	if err := assetID(req.GetPurchaseId()); err != nil {
		return nil, err
	}
	if req.GetAssetAccountId() != "" {
		if err := assetID(req.GetAssetAccountId()); err != nil {
			return nil, err
		}
	}
	if req.GetOccurredAt() == nil || req.OccurredAt.CheckValid() != nil || req.RequestKey == "" {
		return nil, invalidArg("occurred_at and request_key are required")
	}
	ctx = ctxutil.WithFinancialRequest(ctx, req.RequestKey, req)
	amount := domain.Money{CurrencyCode: req.GetAmount().GetCurrencyCode(), MinorUnits: req.GetAmount().GetMinorUnits()}
	t, err := s.svc.PurchaseRefund(ctx, tenant, user, req.PurchaseId, amount, req.OccurredAt.AsTime(), req.AssetAccountId, req.CategoryId)
	if err != nil {
		return nil, mapError(err)
	}
	return &budgetv1.CreatePurchaseRefundResponse{Refund: toProtoTx(t)}, nil
}

func (s *TransactionServer) UpdateTransaction(ctx context.Context, req *budgetv1.UpdateTransactionRequest) (*budgetv1.UpdateTransactionResponse, error) {
	mask := req.GetUpdateMask()
	updated, err := s.svc.Edit(ctx, req.GetId(), func(tx *domain.Transaction) error {
		if req.ExpectedSplitVersion != nil && tx.SplitVersion != req.GetExpectedSplitVersion() ||
			req.ExpectedAssetAccountId != nil && tx.AssetAccountID != req.GetExpectedAssetAccountId() {
			return domain.ErrAssetConflict
		}
		applyFieldMask(tx, req.GetTransaction(), mask)
		return nil
	}, maskAffectsBase(mask))
	if err != nil {
		return nil, mapError(err)
	}
	return &budgetv1.UpdateTransactionResponse{Transaction: toProtoTx(updated)}, nil
}

func (s *TransactionServer) DeleteTransaction(ctx context.Context, req *budgetv1.DeleteTransactionRequest) (*budgetv1.DeleteTransactionResponse, error) {
	if err := s.svc.Delete(ctx, req.GetId()); err != nil {
		return nil, mapError(err)
	}
	return &budgetv1.DeleteTransactionResponse{}, nil
}

func (s *TransactionServer) GetTransaction(ctx context.Context, req *budgetv1.GetTransactionRequest) (*budgetv1.GetTransactionResponse, error) {
	t, err := s.svc.Get(ctx, req.GetId())
	if err != nil {
		return nil, mapError(err)
	}
	return &budgetv1.GetTransactionResponse{Transaction: toProtoTx(t)}, nil
}

func (s *TransactionServer) ListTransactions(ctx context.Context, req *budgetv1.ListTransactionsRequest) (*budgetv1.ListTransactionsResponse, error) {
	tenantID, _ := ctxutil.TenantIDFromContext(ctx)
	var f txusecase.ListFilter
	f.TargetCurrencyCode = req.GetTargetCurrencyCode()
	f.ExcludeExtraordinary = req.GetExcludeExtraordinary()
	if dr := req.GetDateRange(); dr != nil {
		if dr.GetFrom() != nil {
			t := dr.GetFrom().AsTime()
			f.From = &t
		}
		if dr.GetTo() != nil {
			t := dr.GetTo().AsTime()
			f.To = &t
		}
	}
	f.CategoryIDs = req.GetCategoryIds()
	if req.GetType() != budgetv1.TransactionType_TRANSACTION_TYPE_UNSPECIFIED {
		tt := mapTxType(req.GetType())
		f.Type = &tt
	}
	if req.GetMinMinorUnits() != 0 {
		v := req.GetMinMinorUnits()
		f.MinMinorUnits = &v
	}
	if req.GetMaxMinorUnits() != 0 {
		v := req.GetMaxMinorUnits()
		f.MaxMinorUnits = &v
	}
	if req.GetCurrencyCode() != "" {
		v := req.GetCurrencyCode()
		f.CurrencyCode = &v
	}
	if req.GetSearch() != "" {
		v := req.GetSearch()
		f.Search = &v
	}
	if req.GetPage() != nil {
		f.Page = int(req.GetPage().GetPage())
		f.PageSize = int(req.GetPage().GetPageSize())
		if req.GetPage().GetSort() != "" {
			f.Sort = req.GetPage().GetSort()
		}
	}
	items, total, err := s.svc.List(ctx, tenantID, f)
	if err != nil {
		return nil, mapError(err)
	}
	out := make([]*budgetv1.Transaction, 0, len(items))
	for _, it := range items {
		out = append(out, toProtoTx(it))
	}
	pageSize := int32(f.PageSize)
	if pageSize == 0 {
		pageSize = 50
	}
	totalPages := (int32(total) + pageSize - 1) / pageSize
	return &budgetv1.ListTransactionsResponse{Transactions: out, Page: &budgetv1.PageResponse{Page: int32(f.Page), PageSize: pageSize, TotalItems: total, TotalPages: totalPages}}, nil
}

func (s *TransactionServer) GetTransactionsTotals(ctx context.Context, req *budgetv1.GetTransactionsTotalsRequest) (*budgetv1.GetTransactionsTotalsResponse, error) {
	tenantID, _ := ctxutil.TenantIDFromContext(ctx)
	var f txusecase.ListFilter
	f.TargetCurrencyCode = req.GetTargetCurrencyCode()
	f.ExcludeExtraordinary = req.GetExcludeExtraordinary()
	if dr := req.GetDateRange(); dr != nil {
		if dr.GetFrom() != nil {
			t := dr.GetFrom().AsTime()
			f.From = &t
		}
		if dr.GetTo() != nil {
			t := dr.GetTo().AsTime()
			f.To = &t
		}
	}
	f.CategoryIDs = req.GetCategoryIds()
	if req.GetType() != budgetv1.TransactionType_TRANSACTION_TYPE_UNSPECIFIED {
		tt := mapTxType(req.GetType())
		f.Type = &tt
	}
	if req.GetMinMinorUnits() != 0 {
		v := req.GetMinMinorUnits()
		f.MinMinorUnits = &v
	}
	if req.GetMaxMinorUnits() != 0 {
		v := req.GetMaxMinorUnits()
		f.MaxMinorUnits = &v
	}
	if req.GetCurrencyCode() != "" {
		v := req.GetCurrencyCode()
		f.CurrencyCode = &v
	}
	if req.GetSearch() != "" {
		v := req.GetSearch()
		f.Search = &v
	}

	inc, exp, err := s.svc.Totals(ctx, tenantID, f)
	if err != nil {
		return nil, mapError(err)
	}
	return &budgetv1.GetTransactionsTotalsResponse{
		TotalIncome:  &budgetv1.Money{CurrencyCode: inc.CurrencyCode, MinorUnits: inc.MinorUnits},
		TotalExpense: &budgetv1.Money{CurrencyCode: exp.CurrencyCode, MinorUnits: exp.MinorUnits},
	}, nil
}

func toProtoTx(t domain.Transaction) *budgetv1.Transaction {
	var display *budgetv1.Money
	if t.DisplayAmount != nil {
		display = &budgetv1.Money{CurrencyCode: t.DisplayAmount.CurrencyCode, MinorUnits: t.DisplayAmount.MinorUnits}
	}
	var fx *budgetv1.FxInfo
	if t.Fx != nil {
		fx = &budgetv1.FxInfo{
			FromCurrencyCode: t.Fx.FromCurrency,
			ToCurrencyCode:   t.Fx.ToCurrency,
			RateDecimal:      t.Fx.RateDecimal,
			AsOf:             timestamppb.New(t.Fx.AsOf),
			Provider:         t.Fx.Provider,
		}
	}
	var parts []*budgetv1.TransactionCategoryPart
	for _, p := range t.CategoryParts {
		parts = append(parts, &budgetv1.TransactionCategoryPart{CategoryId: p.CategoryID, MinorUnits: p.MinorUnits, RefundedMinorUnits: p.RefundedMinorUnits})
	}
	return &budgetv1.Transaction{
		CategoryParts: parts, SplitVersion: t.SplitVersion,
		Id:                  t.ID,
		TenantId:            t.TenantID,
		UserId:              t.UserID,
		CategoryId:          t.CategoryID,
		Type:                toProtoTxType(t.Type),
		Amount:              &budgetv1.Money{CurrencyCode: t.Amount.CurrencyCode, MinorUnits: t.Amount.MinorUnits},
		BaseAmount:          &budgetv1.Money{CurrencyCode: t.BaseAmount.CurrencyCode, MinorUnits: t.BaseAmount.MinorUnits},
		Fx:                  fx,
		OccurredAt:          timestamppb.New(t.OccurredAt),
		Comment:             t.Comment,
		CreatedAt:           timestamppb.New(t.CreatedAt),
		IsExtraordinary:     t.IsExtraordinary,
		AssetAccountName:    t.AssetAccountName,
		AssetAccountId:      t.AssetAccountID,
		DisplayAmount:       display,
		PaymentOccurrenceId: t.PaymentOccurrenceID,
		RefundOf:            t.RefundOf, RefundedMinorUnits: t.RefundedMinorUnits,
	}
}

func mapTxType(t budgetv1.TransactionType) domain.TransactionType {
	switch t {
	case budgetv1.TransactionType_TRANSACTION_TYPE_INCOME:
		return domain.TransactionTypeIncome
	case budgetv1.TransactionType_TRANSACTION_TYPE_EXPENSE:
		return domain.TransactionTypeExpense
	default:
		return ""
	}
}

func toProtoTxType(t domain.TransactionType) budgetv1.TransactionType {
	switch t {
	case domain.TransactionTypeIncome:
		return budgetv1.TransactionType_TRANSACTION_TYPE_INCOME
	case domain.TransactionTypeExpense:
		return budgetv1.TransactionType_TRANSACTION_TYPE_EXPENSE
	default:
		return budgetv1.TransactionType_TRANSACTION_TYPE_UNSPECIFIED
	}
}

func applyFieldMask(cur *domain.Transaction, patch *budgetv1.Transaction, mask *fieldmaskpb.FieldMask) {
	if patch == nil || mask == nil {
		return
	}
	for _, p := range mask.Paths {
		switch p {
		case "category_id":
			cur.CategoryID = patch.GetCategoryId()
		case "type":
			cur.Type = mapTxType(patch.GetType())
		case "amount":
			if patch.GetAmount() != nil {
				cur.Amount.CurrencyCode = patch.GetAmount().GetCurrencyCode()
				cur.Amount.MinorUnits = patch.GetAmount().GetMinorUnits()
			}
		case "occurred_at":
			if patch.GetOccurredAt() != nil {
				cur.OccurredAt = patch.GetOccurredAt().AsTime()
			}
		case "comment":
			cur.Comment = patch.GetComment()
		case "is_extraordinary":
			cur.IsExtraordinary = patch.GetIsExtraordinary()
		case "asset_account_id":
			cur.AssetAccountID = patch.GetAssetAccountId()
		}
	}
}

func maskAffectsBase(mask *fieldmaskpb.FieldMask) bool {
	if mask == nil {
		return false
	}
	for _, p := range mask.Paths {
		if p == "amount" || p == "occurred_at" {
			return true
		}
	}
	return false
}
