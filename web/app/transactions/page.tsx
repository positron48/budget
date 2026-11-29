"use client";
import {useDisplayCurrency} from "@/lib/display-currency";

import Link from "next/link";
import { useClients } from "@/app/providers";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, useCallback, useRef, useEffect } from "react";
import { TransactionType, CategoryKind } from "@/proto/budget/v1/common_pb";
import { useTranslations, useLocale } from "next-intl";
import { Icon, Button, Card, CardContent, TransactionStats, CategoryBadge, Modal, SortableHeader, ExportButton, QuickFilters, useToast, Select } from "@/components";
import { formatDateLocal } from "@/lib/utils";
import AssetAccountSelect from "@/components/assets/AssetAccountSelect";
import { assetAmountInput, parseAssetAmount, assetMoney } from "@/lib/assets";
import TransactionSplitDialog from "./TransactionSplitDialog";
import { categoryLabel } from "@/lib/transaction-categories";
import PurchaseRefundDialog from "./PurchaseRefundDialog";
import type { Transaction } from "@/proto/budget/v1/transaction_pb";
import ImportWizard from "./ImportWizard";
import NewTransactionForm, { NewTxFormRef } from "./NewTransactionForm";
import FiltersForm from "@/components/FiltersForm";

const SURFACE_CARD = "rounded-lg border border-border bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/60";
const PANEL_CARD = "rounded-lg border border-border bg-secondary/40";

function TransactionsInner() {
  const {currency, tenant} = useDisplayCurrency();
  const { transaction, category } = useClients();
  const t = useTranslations("transactions");
  const tc = useTranslations("common");
  const locale = useLocale();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [type, setType] = useState<number>(0);
  // Устанавливаем фильтр по умолчанию на текущий месяц
  const getCurrentMonthRange = () => {
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    
    return {
      from: formatDateLocal(firstDay),
      to: formatDateLocal(lastDay)
    };
  };

  const defaultRange = getCurrentMonthRange();
  const [from, setFrom] = useState<string>(defaultRange.from);
  const [to, setTo] = useState<string>(defaultRange.to);
  const [search, setSearch] = useState<string>("");
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [sort, setSort] = useState<string>("occurred_at desc"); // Default sort by date descending
  const formRef = useRef<NewTxFormRef>(null);

  const setTypeCallback = useCallback((value: number) => setType(value), []);
  const setFromCallback = useCallback((value: string) => setFrom(value), []);
  const setToCallback = useCallback((value: string) => setTo(value), []);
  const setSearchCallback = useCallback((value: string) => setSearch(value), []);
  const setSelectedCategoryIdsCallback = useCallback((value: string[]) => setSelectedCategoryIds(value), []);

  // Debounce search so we don't fire a request on every keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const handleSort = useCallback((field: string, direction: "asc" | "desc" | null) => {
    if (direction === null) {
      setSort("occurred_at desc"); // Reset to default
    } else {
      setSort(`${field} ${direction}`);
    }
    setPage(1); // Reset to first page when sorting changes
  }, []);
  


  const request = useMemo(() => {
    const req: any = { page: { page, pageSize, sort }, targetCurrencyCode: currency };
    if (type) req.type = type;
    if (from || to) {
      req.dateRange = {};
      if (from) {
        const f = new Date(`${from}T00:00:00`); // local midnight
        req.dateRange.from = { seconds: Math.floor(f.getTime() / 1000) };
      }
      if (to) {
        const tdate = new Date(`${to}T00:00:00`); // local midnight
        tdate.setDate(tdate.getDate() + 1); // upper bound exclusive: next local midnight
        req.dateRange.to = { seconds: Math.floor(tdate.getTime() / 1000) };
      }
    }
    if (debouncedSearch) req.search = debouncedSearch;
    if (selectedCategoryIds.length) req.categoryIds = selectedCategoryIds;
    return req;
  }, [page, pageSize, sort, type, from, to, debouncedSearch, selectedCategoryIds, currency]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["transactions", tenant, request],
    queryFn: async () => (await transaction.listTransactions(request as any)) as any,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 300000, // 5 минут
    refetchInterval: false,
    refetchOnMount: false,
    gcTime: 600000, // 10 минут

  });

  // Totals for full filtered period via RPC (ignores pagination)
  const totalsRequest = useMemo(() => {
    const req: any = {targetCurrencyCode: currency};
    if (type) req.type = type;
    if (from || to) {
      req.dateRange = {};
      if (from) {
        const f = new Date(`${from}T00:00:00`);
        req.dateRange.from = { seconds: Math.floor(f.getTime() / 1000) };
      }
      if (to) {
        const tdate = new Date(`${to}T00:00:00`);
        tdate.setDate(tdate.getDate() + 1);
        req.dateRange.to = { seconds: Math.floor(tdate.getTime() / 1000) };
      }
    }
    if (debouncedSearch) req.search = debouncedSearch;
    if (selectedCategoryIds.length) req.categoryIds = selectedCategoryIds;
    return req;
  }, [type, from, to, debouncedSearch, selectedCategoryIds, currency]);

  const { data: totalsData, isLoading: totalsLoading, error: totalsError } = useQuery({
    queryKey: ["transactionsTotals", tenant, totalsRequest],
    queryFn: async () => {
      const resp = await transaction.getTransactionsTotals(totalsRequest as any);
      return {
        totalIncome: Number(resp?.totalIncome?.minorUnits || 0),
        totalExpenses: Number(resp?.totalExpense?.minorUnits || 0),
        currencyCode: resp?.totalIncome?.currencyCode || resp?.totalExpense?.currencyCode || "RUB",
      };
    },
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 300000,
  });

  // Загружаем категории для фильтров и отображения
  const { data: categoriesData, isLoading: categoriesLoading } = useQuery({
    queryKey: ["categories", tenant, locale],
    queryFn: async () => {
      try {
        // Загружаем категории доходов
        const incomeResult = await category.listCategories({
          kind: CategoryKind.INCOME,
          includeInactive: false,
          locale
        } as any);

        // Загружаем категории расходов
        const expenseResult = await category.listCategories({
          kind: CategoryKind.EXPENSE,
          includeInactive: true,
          locale
        } as any);
        
        // Объединяем результаты
        const combinedResult = {
          categories: [
            ...(incomeResult.categories || []),
            ...(expenseResult.categories || [])
          ]
        };
        
        return combinedResult;
      } catch (error) {
        throw error;
      }
    },
    staleTime: 5 * 60 * 1000, // 5 минут
  });

  const refetchListAndTotals = useCallback(() => {
    ["payments", "dashboard-monthly", "dashboard-recent", "monthly", "summary", "exportTransactions"].forEach(key=>qc.invalidateQueries({queryKey:[key]}));
      qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["transactionsTotals"] });
    qc.invalidateQueries({ queryKey: ["assets"] });
  }, [qc]);

  const deleteMut = useMutation({
    mutationFn: async (id: string) => await transaction.deleteTransaction({ id } as any),
    onSuccess: () => refetchListAndTotals(),
  });

  const clearFilters = useCallback(() => {
    setType(0);
    const defaultRange = getCurrentMonthRange();
    setFrom(defaultRange.from);
    setTo(defaultRange.to);
    setSearch("");
    setSelectedCategoryIds([]);
    setSort("occurred_at desc");
    setPage(1);
  }, []);

  // "Active" means the user deviated from the default current-month view.
  const hasActiveFilters = useMemo(() => {
    const def = getCurrentMonthRange();
    return Boolean(
      type ||
      search ||
      selectedCategoryIds.length > 0 ||
      from !== def.from ||
      to !== def.to
    );
  }, [type, search, selectedCategoryIds, from, to]);

  const filtersProps = useMemo(() => ({
    type,
    from,
    to,
    search,
    selectedCategoryIds,
    categoriesLoading,
    categoriesData,
    onTypeChange: setTypeCallback,
    onFromChange: setFromCallback,
    onToChange: setToCallback,
    onSearchChange: setSearchCallback,
    onCategoryIdsChange: setSelectedCategoryIdsCallback,
  }), [type, from, to, search, selectedCategoryIds, categoriesLoading, categoriesData, setTypeCallback, setFromCallback, setToCallback, setSearchCallback, setSelectedCategoryIdsCallback]);

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Header */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold text-foreground mb-1">
                {t("title")}
              </h1>
              <p className="text-muted-foreground">
                {t("description")}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ExportButton
                type={type}
                from={from}
                to={to}
                search={search}
                selectedCategoryIds={selectedCategoryIds}
                disabled={isLoading || !!error}
              />
              <Button
                variant="secondary"
                icon="upload"
                onClick={() => setShowImport(true)}
                className="shadow-sm"
              >
                {t("import")}
              </Button>
              <Button
                icon="plus"
                onClick={() => setShowCreate(true)}
                className="shadow-sm"
              >
                {t("create")}
              </Button>
            </div>
          </div>
        </div>

        {/* Quick Filters */}
        <QuickFilters
          from={from}
          to={to}
          onFromChange={setFromCallback}
          onToChange={setToCallback}
        />

        {totalsError && <p role="alert" className="mb-4 text-destructive">{locale === "ru" ? "Не удалось пересчитать итоги в выбранную валюту." : "Could not convert totals to the selected currency."}</p>}
        {/* Statistics (full filtered period, ignores pagination) */}
        {!isLoading && !error && Number(data?.page?.totalItems || 0) > 0 && !totalsLoading && !totalsError && totalsData && (
          <div className="mb-4">
            <TransactionStats
              totalIncome={totalsData.totalIncome}
              totalExpenses={totalsData.totalExpenses}
              currencyCode={totalsData.currencyCode || "RUB"}
              period={t("periodCurrent") as string}
            />
          </div>
        )}



        {/* Content */}
        {isLoading && (
          <div className="flex items-center justify-center py-12">
            <div className="flex flex-col items-center space-y-3">
              <div className="w-8 h-8 border-4 border-border/60 border-t-primary rounded-full animate-spin"></div>
              <span className="text-muted-foreground font-medium">{tc("loading")}</span>
            </div>
          </div>
        )}

        {error && (
          <Card className="border border-[hsl(var(--negative)/0.4)] bg-[hsl(var(--negative)/0.08)]">
            <CardContent className="pt-4">
              <div className="flex items-center space-x-2 text-[hsl(var(--negative))]">
                <Icon name="alert-circle" size={16} />
                <span className="font-medium">{(error as any).message}</span>
              </div>
            </CardContent>
          </Card>
        )}

        {!isLoading && !error && (
          <>
            <div className="relative">

              
              {/* Compact filters attached to table */}
              {showFilters && (
                <FiltersForm {...filtersProps} />
              )}
              
              <TransactionTable key={tenant}
                items={data?.transactions ?? []}
                categories={categoriesData?.categories ?? []}
                categoriesLoading={categoriesLoading}
                onDelete={(id: string) => deleteMut.mutate(id)}
                isDeleting={deleteMut.isPending}
                onChanged={refetchListAndTotals}
                showFilters={showFilters}
                setShowFilters={setShowFilters}
                hasActiveFilters={hasActiveFilters}
                clearFilters={clearFilters}
                currentSort={sort}
                onSort={handleSort}
              />
              <Modal
                open={showCreate}
                title={t("newTransaction") as string}
                onClose={() => setShowCreate(false)}
                maxWidthClass="max-w-xl"
                footer={(
                  <>
                    <Button variant="outline" onClick={() => setShowCreate(false)}>{tc("cancel")}</Button>
                    <Button variant="primary" id="new-tx-save" onClick={() => formRef.current?.submit()}>{tc("save")}</Button>
                    <Button variant="secondary" id="new-tx-save-more" onClick={() => formRef.current?.submitAndAddMore()}>{t("saveAndAddMore")}</Button>
                  </>
                )}
              >
                {/* We need a form element to bind submit to footer button */}
                <div>
                  <NewTransactionForm
                    ref={formRef}
                    onClose={() => setShowCreate(false)}
                    onSaved={() => setPage(1)}
                  />
                </div>
              </Modal>

              {/* Import modal */}
              <Modal
                open={showImport}
                title={t("importTitle") as string}
                onClose={() => setShowImport(false)}
                maxWidthClass="max-w-3xl"
                footer={(
                  <>
                    <Button variant="outline" onClick={() => setShowImport(false)}>{tc("close")}</Button>
                  </>
                )}
              >
                <ImportWizard
                  onClose={() => setShowImport(false)}
                  onCompleted={(_inserted) => {
                    setShowImport(false);
                    setPage(1);
                    refetchListAndTotals();
                  }}
                />
              </Modal>
            </div>

            {/* Pagination */}
            {data?.page && (
              <div className={`${SURFACE_CARD} mt-4 flex items-center justify-between p-4 rounded-lg`}>
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <span>
                    {t("showing")} {((page - 1) * pageSize) + 1} - {Math.min(page * pageSize, Number(data.page.totalItems))} {t("of")} {Number(data.page.totalItems)} {t("transactions")}
                  </span>
                  <Select
                    size="sm"
                    className="w-20"
                    value={pageSize}
                    onChange={(v) => { setPageSize(Number(v)); setPage(1); }}
                    options={[10, 20, 50, 100].map((n) => ({ value: n, label: String(n) }))}
                  />
                </div>
                <div className="flex items-center space-x-2">
                  <Button
                    size="sm"
                    variant="outline"
                    icon="chevron-left"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1"
                  >
                    {t("prev")}
                  </Button>
                  <div className="px-3 py-1 text-sm font-medium bg-[hsl(var(--primary)/0.15)] text-[hsl(var(--primary))] rounded">
                    {page} / {Number(data.page.totalPages)}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    icon="chevron-right"
                    iconPosition="right"
                    disabled={page >= Number(data.page.totalPages)}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-3 py-1"
                  >
                    {t("next")}
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <TransactionsInner />
  );
}



function TransactionTable({
  items,
  categories,
  categoriesLoading,
  onDelete,
  isDeleting,
  onChanged,
  showFilters,
  setShowFilters,
  hasActiveFilters,
  clearFilters,
  currentSort,
  onSort,
}: {
  items: any[];
  categories: any[];
  categoriesLoading: boolean;
  onDelete: (id: string) => void;
  isDeleting: boolean;
  onChanged: () => void;
  showFilters: boolean;
  setShowFilters: (show: boolean) => void;
  hasActiveFilters: boolean | string | number;
  clearFilters: () => void;
  currentSort: string;
  onSort: (field: string, direction: "asc" | "desc" | null) => void;
}) {
  const { transaction } = useClients();
  const t = useTranslations("transactions");
  const locale = useLocale();
  const toast = useToast();
  const tableCardClass = `${SURFACE_CARD} shadow-lg overflow-hidden !rounded-lg`;
  const inlineInputClass =
    "w-full px-2 py-1 rounded-md border border-border bg-background/80 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-transparent";
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editComment, setEditComment] = useState<string>("");
  const [editAmount, setEditAmount] = useState<string>("");
  const [editCategoryId, setEditCategoryId] = useState<string>("");
  const [editDate, setEditDate] = useState<string>("");
  const [editAssetAccount, setEditAssetAccount] = useState("");
  const [editIsExtraordinary, setEditIsExtraordinary] = useState(false);
  const [splitPurchase,setSplitPurchase] = useState<Transaction | null>(null);
  const [refundPurchase, setRefundPurchase] = useState<Transaction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const updateMut = useMutation({
    mutationFn: async (payload: { 
      id: string; 
      comment?: string; 
      amountInput?: string;
      assetAccountId?: string;
      categoryId?: string;
      occurredAt?: { seconds: number };
      isExtraordinary?: boolean;
    }) => {
      const paths: string[] = [];
      const tx: any = {};
      if (payload.assetAccountId !== undefined) { paths.push("asset_account_id"); tx.assetAccountId = payload.assetAccountId; }
      if (payload.comment !== undefined) {
        paths.push("comment");
        tx.comment = payload.comment;
      }
      if (payload.amountInput !== undefined) {
        paths.push("amount");
        // Находим оригинальную транзакцию для получения currencyCode
        const originalTx = items.find(t => t.id === payload.id);
        tx.amount = { 
          minorUnits: parseAssetAmount(payload.amountInput, true),
          currencyCode: originalTx?.amount?.currencyCode || "RUB"
        };
      }
      if (payload.categoryId !== undefined) {
        paths.push("category_id");
        if (payload.categoryId !== null) {
          // Проверяем, что категория существует в списке
          const categoryExists = categories.some(cat => cat.id === payload.categoryId);
          if (categoryExists) {
            tx.categoryId = payload.categoryId;
          } else {
            throw new Error(t("categoryNotFound"));
          }
        } else {
          tx.categoryId = null;
        }
      }
      if (payload.occurredAt !== undefined) {
        paths.push("occurred_at");
        tx.occurredAt = payload.occurredAt;
      }
      if (payload.isExtraordinary !== undefined) {
        paths.push("is_extraordinary");
        tx.isExtraordinary = payload.isExtraordinary;
      }
      return transaction.updateTransaction({
        id: payload.id,
        transaction: tx,
        updateMask: { paths },
      } as any);
    },
    onSuccess: () => {
      setEditingId(null);
      onChanged();
    },
    onError: (error) => {
      // Сбрасываем состояние редактирования при ошибке
      setEditingId(null);
      toast.error(`${t("updateError")}: ${(error as any).message}`);
    },
  });

  // Отладочная информация

  // Не возвращаемся раньше времени, чтобы показать таблицу с фильтрами даже когда транзакций нет

  return (
    <Card className={tableCardClass}>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-secondary/40">
            <tr>
              <SortableHeader
                field="type"
                currentSort={currentSort}
                onSort={onSort}
                defaultDirection="asc"
              >
                {t("type")}
              </SortableHeader>
              <SortableHeader
                field="occurred_at"
                currentSort={currentSort}
                onSort={onSort}
                defaultDirection="desc"
              >
                {t("date")}
              </SortableHeader>
              <SortableHeader
                field="comment"
                currentSort={currentSort}
                onSort={onSort}
                defaultDirection="asc"
              >
                {t("comment")}
              </SortableHeader>
              <SortableHeader
                field="category_code"
                currentSort={currentSort}
                onSort={onSort}
                defaultDirection="asc"
              >
                {t("category")}
              </SortableHeader>
              <SortableHeader
                field="amount_numeric"
                currentSort={currentSort}
                onSort={onSort}
                className="text-right"
                defaultDirection="asc"
              >
                {t("amount")}
              </SortableHeader>
              <SortableHeader
                field="is_extraordinary"
                currentSort={currentSort}
                onSort={onSort}
                defaultDirection="desc"
              >
                {t("extraordinaryShort")}
              </SortableHeader>
              <th className="px-4 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">
                <div className="flex items-center justify-end space-x-2">
                  {hasActiveFilters && (
                    <button
                      onClick={clearFilters}
                      className="inline-flex items-center p-1 text-xs text-[hsl(var(--negative))] hover:text-[hsl(var(--negative)/0.7)] transition-colors duration-200"
                      title={t("clearFilters")}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                  <button
                    onClick={() => setShowFilters(!showFilters)}
                    className="inline-flex items-center p-1 text-xs text-muted-foreground hover:text-[hsl(var(--primary))] transition-colors duration-200"
                    title={t("toggleFilters")}
                  >
                    <Icon name="filter" size={14} />
                    {hasActiveFilters && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-[hsl(var(--primary))] rounded-full"></span>
                    )}
                  </button>
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {items.map((tx: any) => (
              <tr key={tx?.id} className="hover:bg-secondary/30 transition-colors">
                <td className="px-4 py-3">
                  <div
                    className={`inline-flex items-center px-2 py-1 text-xs font-medium ${
                      tx?.type === TransactionType.EXPENSE && !tx.refundOf
                        ? "text-[hsl(var(--negative))]"
                        : "text-[hsl(var(--positive))]"
                    }`}
                  >
                    <Icon
                      name={tx?.type === TransactionType.EXPENSE && !tx.refundOf ? "trending-down" : "trending-up"}
                      size={12}
                      className="mr-1"
                    />
                    {tx.refundOf ? t("refund") : tx?.type === TransactionType.EXPENSE ? t("expense") : t("income")}
                  </div>
                </td>
                <td className="px-4 py-3">
                  {editingId === tx?.id ? (
                    <input
                      type="datetime-local"
                      className={inlineInputClass}
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      autoComplete="off"
                    />
                  ) : (
                    <div className="text-sm text-foreground">
                      {tx?.occurredAt?.seconds ? new Date(Number(tx.occurredAt.seconds) * 1000).toLocaleDateString() : ""}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  {editingId === tx?.id ? (
                    <input
                      className={inlineInputClass}
                      placeholder={t("comment")}
                      value={editComment}
                      onChange={(e) => setEditComment(e.target.value)}
                      autoComplete="off"
                    />
                  ) : (
                    <div className="text-sm text-foreground">
                      {tx?.comment || t("noComment")}
 {tx?.paymentOccurrenceId&&<Link className="block text-xs underline text-amber-600" href="/payments">{t("linkedPaymentWarning")}</Link>}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  {editingId === tx?.id ? (
                    categoriesLoading ? (
                      <div className={`${inlineInputClass} text-center text-muted-foreground`}>
                        {t("loadingCategories")}
                      </div>
                    ) : (
                      <select
                        className={inlineInputClass}
                        value={editCategoryId}
                        onChange={(e) => setEditCategoryId(e.target.value)}
                      >
                        <option value="">{t("noCategory")}</option>
                        {categories
                          .filter((cat: any) => {
                            const isExpense = tx?.type === TransactionType.EXPENSE;
                            const isIncome = tx?.type === TransactionType.INCOME;

                            if (isExpense) {
                              return cat.kind === CategoryKind.EXPENSE && (cat.isActive || cat.id === tx.categoryId);
                            } else if (isIncome) {
                              return cat.kind === CategoryKind.INCOME;
                            }
                            return true;
                          })
                          .map((cat: any) => {
                            return (
                              <option key={cat.id} value={cat.id}>
                                {categoryLabel(categories, cat.id, locale)}
                              </option>
                            );
                          })}
                      </select>
                    )
                  ) : (
                    <CategoryBadge
                      categoryId={tx?.categoryId}
                      categoryCode={categories.find((c) => c.id === tx?.categoryId)?.code}
                      categoryTranslations={categories.find((c) => c.id === tx?.categoryId)?.translations}
                      type={tx?.type === TransactionType.EXPENSE ? "expense" : "income"}
                    />
                  )}
                  {editingId !== tx.id && <>
                    {tx.categoryParts?.length > 0 && <ul className="mt-1 text-xs text-muted-foreground">
                      <li>{categoryLabel(categories,tx.categoryId,locale)} · {assetMoney(tx.amount.minorUnits - tx.categoryParts.reduce((sum: bigint,p: { minorUnits: bigint }) => sum+p.minorUnits,0n),tx.amount.currencyCode,locale)}</li>
                      {tx.categoryParts.map((p: { categoryId:string; minorUnits:bigint }) => <li key={p.categoryId}>{categoryLabel(categories,p.categoryId,locale)} · {assetMoney(p.minorUnits,tx.amount.currencyCode,locale)}</li>)}
                    </ul>}
                    {tx.type === TransactionType.EXPENSE && !tx.refundOf && tx.amount?.minorUnits > 1n &&
                      <button className="block mt-1 text-sm text-primary underline" onClick={() => setSplitPurchase(tx)}>{t("splitAction")}</button>}
                  </>}
                </td>
                <td className="px-4 py-3 text-right">
                  {editingId === tx?.id ? (
                    <input
                      className={`${inlineInputClass} w-24 text-right`}
                      placeholder="0.00"
                      type="text"
                      value={editAmount}
                      onChange={(e) => {
                        const value = e.target.value;
                        if (value === "" || /^[0-9]*[.,]?[0-9]{0,2}$/.test(value)) {
                          setEditAmount(value);
                        }
                      }}
                      autoComplete="off"
                    />
                  ) : (
                    <div
                      className={`text-sm font-semibold ${
                        tx?.type === TransactionType.EXPENSE && !tx.refundOf
                          ? "text-[hsl(var(--negative))]"
                          : "text-[hsl(var(--positive))]"
                      }`}
                    >
                      {tx?.type === TransactionType.EXPENSE && !tx.refundOf ? "-" : "+"}
                      {assetMoney(tx.refundOf ? -tx.amount.minorUnits : tx?.amount?.minorUnits ?? 0n, tx?.amount?.currencyCode, locale)}{tx?.displayAmount && tx.amount?.currencyCode !== tx.displayAmount.currencyCode && <span className="block text-xs text-muted-foreground">≈ {assetMoney(tx.refundOf ? -tx.displayAmount.minorUnits : tx.displayAmount.minorUnits, tx.displayAmount.currencyCode, locale)}</span>}
                    </div>
                  )}
                  {tx.refundedMinorUnits > 0n && <p className="text-xs text-muted-foreground">{t("refundedSummary", {
                    amount: assetMoney(tx.refundedMinorUnits, tx.amount.currencyCode, locale),
                    net: assetMoney(tx.amount.minorUnits - tx.refundedMinorUnits, tx.amount.currencyCode, locale),
                  })}</p>}
                </td>
                <td className="px-4 py-3">
                  {editingId === tx?.id && <div className="mb-3 min-w-40"><AssetAccountSelect value={editAssetAccount} onChange={setEditAssetAccount} currency={tx?.amount?.currencyCode || "RUB"} hint={false} /></div>}
                  {editingId !== tx?.id && tx?.assetAccountId && <a className="mb-2 block text-xs text-[hsl(var(--primary))]" href={`/assets/${tx.assetAccountId}`}>{tx.assetAccountName || (locale === "ru" ? "Связанный счёт" : "Linked account")}</a>}
                  {editingId === tx?.id ? (
                    <label className="inline-flex items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[hsl(var(--primary))]"
                        checked={editIsExtraordinary}
                        onChange={(e) => setEditIsExtraordinary(e.target.checked)}
                      />
                      <span>{t("extraordinaryShort")}</span>
                    </label>
                  ) : tx?.isExtraordinary ? (
                    <span className="inline-flex rounded border border-[hsl(var(--primary)/0.35)] bg-[hsl(var(--primary)/0.12)] px-2 py-1 text-xs font-medium text-[hsl(var(--primary))]">
                      {t("extraordinaryShort")}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">-</span>
                  )}
                </td>
                <td className="px-4 py-3 text-center">
                  {editingId === tx?.id ? (
                    <div className="flex items-center justify-center space-x-1">
                      <Button
                        size="sm"
                        variant="primary"
                        loading={updateMut.isPending}
                        icon="check"
                        onClick={() => {
                          updateMut.mutate({
                              id: tx.id as string,
                              comment: editComment,
                              amountInput: editAmount || undefined,
                              categoryId: editCategoryId === "" ? undefined : editCategoryId,
                              occurredAt: editDate ? { seconds: Math.floor(new Date(editDate).getTime() / 1000) } : undefined,
                              isExtraordinary: editIsExtraordinary,
                              assetAccountId: editAssetAccount,
                            });
                        }}
                        >
                        {updateMut.isPending ? t("saving") : t("save")}
                      </Button>
                      <Button 
                        size="sm"
                        variant="outline"
                        onClick={() => setEditingId(null)}
                      >
                        {t("cancel")}
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center space-x-1">
                      {tx.type === TransactionType.EXPENSE && !tx.refundOf && tx.amount?.minorUnits > (tx.refundedMinorUnits ?? 0n) &&
                        <Button size="sm" variant="outline" onClick={() => setRefundPurchase(tx)}>{t("recordRefund")}</Button>}
                      <button
                        onClick={() => {
                          setEditingId(tx?.id);
                          setEditComment(tx?.comment ?? "");
                          setEditAssetAccount(tx?.assetAccountId || "");
                          setEditAmount(tx?.amount?.minorUnits ? assetAmountInput(tx.amount.minorUnits) : "");
                          setEditCategoryId(tx?.categoryId ?? "");
                          setEditIsExtraordinary(Boolean(tx?.isExtraordinary));
                          const toLocalInput = (d: Date) => {
                            const pad = (n: number) => String(n).padStart(2, "0");
                            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
                          };
                          setEditDate(tx?.occurredAt?.seconds ? toLocalInput(new Date(Number(tx.occurredAt.seconds) * 1000)) : "");
                        }}
                        className="p-1 text-[hsl(var(--primary))] hover:text-[hsl(var(--primary)/0.8)] transition-colors	duration-200"
                        disabled={Boolean(tx.refundOf || tx.refundedMinorUnits > 0n)}
                        title={tx.refundedMinorUnits > 0n ? t("refundLocked") : t("edit")}
                      >
                        <Icon name="edit" size={16} />
                      </button>
                      <button
                        onClick={() => {
                          if (isDeleting) return;
                          setDeleteTarget(tx?.id || null);
                        }}
                        disabled={isDeleting || tx.refundedMinorUnits > 0n}
                        className="p-1 text-[hsl(var(--negative))] hover:text-[hsl(var(--negative)/0.7)] transition-colors	duration-200 disabled:opacity-50"
                        title={tx.refundedMinorUnits > 0n ? t("refundLocked") : t("delete")}
                      >
                        {isDeleting ? (
                          <div className="w-4 h-4 border-2 border-[hsl(var(--negative)/0.5)] border-t-[hsl(var(--negative))] rounded-full animate-spin" />
                        ) : (
                          <Icon name="trash" size={16} />
                        )}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center">
                  <div className="inline-flex items-center justify-center w-16 h-16 bg-secondary/60 rounded-full mb-4">
                    <Icon name="receipt" size={32} className="text-muted-foreground" />
                  </div>
                  <h3 className="text-xl font-bold text-foreground mb-2">{t("noTransactions")}</h3>
                  <p className="text-muted-foreground">{t("noTransactionsDescription")}</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {splitPurchase && <TransactionSplitDialog purchase={splitPurchase} categories={categories} onClose={() => setSplitPurchase(null)} onSaved={() => {setSplitPurchase(null); onChanged();}} />}
      {refundPurchase && <PurchaseRefundDialog categories={categories} purchase={refundPurchase} onClose={() => setRefundPurchase(null)} onSaved={() => { setRefundPurchase(null); onChanged(); }} />}
      <Modal
        open={Boolean(deleteTarget)}
        title={t("delete")}
        onClose={() => setDeleteTarget(null)}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              icon="trash"
              onClick={() => {
                if (!deleteTarget) return;
                onDelete(deleteTarget);
                setDeleteTarget(null);
              }}
            >
              {t("delete")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">{t("confirmDelete")}</p>
      </Modal>
    </Card>
  );
}
