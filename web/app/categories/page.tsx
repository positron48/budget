"use client";

import { categoryName } from "@/lib/transaction-categories";
import CategoryIcon from "@/components/CategoryIcon";
import React, { useState } from "react";
import { useAssetTenant } from "@/lib/assets";
import { useClients } from "@/app/providers";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { LoadingSpinner, Icon, Button, ConfirmDialog, useToast } from "@/components";

// enums are numeric in TS output; 2 = EXPENSE, 1 = INCOME

function CategoriesInner({tenant}: {tenant: string}) {
  const { category } = useClients();
  const qc = useQueryClient();
  const locale = useLocale();
  const nameOf = (item: Parameters<typeof categoryName>[0]) => categoryName(item, locale);
  const t = useTranslations("categories");
  const tc = useTranslations("common");
  const toast = useToast();
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const expenseInputRef = React.useRef<HTMLInputElement | null>(null);
  const incomeInputRef = React.useRef<HTMLInputElement | null>(null);
  const surfaceCard = "border border-border bg-card";
  
  // Get all categories (both expense and income)
  const { data, error, isLoading } = useQuery({
    queryKey: ["categories", "all", tenant],
    queryFn: async () => {
      const [expenseCategories, incomeCategories] = await Promise.all([
        category.listCategories({ kind: 2, includeInactive: true } as any),
        category.listCategories({ kind: 1, includeInactive: true } as any),
      ]);
      return {
        expenseCategories: expenseCategories?.categories || [],
        incomeCategories: incomeCategories?.categories || [],
      };
    },
    retry: false,
    refetchOnWindowFocus: false,
  });

  // Sort categories: active first, then inactive, then alphabetically
  const sortCategories = (categories: any[]) => {
    return [...categories].sort((a, b) => {
      // First sort by active status (active first)
      if (a.isActive !== b.isActive) {
        return a.isActive ? -1 : 1;
      }
      return nameOf(a).localeCompare(nameOf(b), locale);
    });
  };

  const expenseCategories = sortCategories(data?.expenseCategories || []);
  const incomeCategories = sortCategories(data?.incomeCategories || []);

  // Quick add form states
  const [newExpenseCode, setNewExpenseCode] = useState("");
  const [newIncomeCode, setNewIncomeCode] = useState("");

  // Create mutations
  const createExpenseMut = useMutation({
    mutationFn: async (code: string) => {
      // Check for duplicates
      const isDuplicate = expenseCategories.some(cat => (cat.code.toLowerCase() === code.toLowerCase() || nameOf(cat).toLowerCase() === code.toLowerCase()));
      if (isDuplicate) {
        throw new Error(t("errDuplicate"));
      }
      return await category.createCategory({ kind: 2, code, isActive: true } as any);
    },
    onSuccess: async () => {
      setNewExpenseCode("");
      await qc.invalidateQueries({ queryKey: ["categories"] });
      // Focus expense input after data refetch settles
      setTimeout(() => expenseInputRef.current?.focus(), 0);
    },
  });

  const createIncomeMut = useMutation({
    mutationFn: async (code: string) => {
      // Check for duplicates
      const isDuplicate = incomeCategories.some(cat => (cat.code.toLowerCase() === code.toLowerCase() || nameOf(cat).toLowerCase() === code.toLowerCase()));
      if (isDuplicate) {
        throw new Error(t("errDuplicate"));
      }
      return await category.createCategory({ kind: 1, code, isActive: true } as any);
    },
    onSuccess: async () => {
      setNewIncomeCode("");
      await qc.invalidateQueries({ queryKey: ["categories"] });
      // Focus income input after data refetch settles
      setTimeout(() => incomeInputRef.current?.focus(), 0);
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const response = await category.deleteCategory({ id } as any);
      return response;
    },
    onSuccess: () => {
      setDeleteTargetId(null);
      qc.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (error: any) => {
      setDeleteTargetId(null);
      if (error?.message?.includes("foreign key constraint") || error?.message?.includes("transactions_category_id_fkey")) {
        toast.error(t("errDeleteInUse"));
      } else {
        toast.error(t("errDeleteGeneric"));
      }
    },
  });
  
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState<string>("");
  const [editError, setEditError] = useState<string>("");
  
  const updateMut = useMutation({
    mutationFn: async (payload: { id: string; code: string; isActive: boolean }) => {
      // Validate empty name
      if (!payload.code.trim()) {
        throw new Error(t("errEmptyName"));
      }
      
      // Check for duplicates (excluding current category)
      const allCategories = [...expenseCategories, ...incomeCategories];
      const isDuplicate = allCategories.some(cat => 
        cat.id !== payload.id && nameOf(cat).toLowerCase() === payload.code.toLowerCase()
      );
      if (isDuplicate) {
        throw new Error(t("errDuplicate"));
      }
      
      const current = allCategories.find(c => c.id === payload.id);
      if (current?.translations?.length) {
        const translation = current.translations.find((tr: { locale: string }) => tr.locale === locale);
        return category.updateCategory({
          ...payload, code: current.code, parentId: current.parentId,
          translations: [{ locale, name: payload.code.trim(), description: translation?.description || "" }],
        });
      }
      return category.updateCategory(payload);
    },
    onSuccess: () => {
      setEditingId(null);
      setEditError("");
      qc.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (error: any) => {
      setEditError(error.message);
    },
  });

  const toggleActiveMut = useMutation({
    mutationFn: async (payload: { id: string; isActive: boolean }) => {
      const categoryItem = [...expenseCategories, ...incomeCategories].find(c => c.id === payload.id);
      if (!categoryItem) {
        throw new Error(t("errNotFound"));
      }
      
      return await category.updateCategory({
        id: payload.id,
        code: categoryItem.code,
        parentId: categoryItem.parentId,
        isActive: payload.isActive,
      } as any);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["categories"] });
    },
  });
  
  const startEdit = (c: any) => {
    setEditingId(c?.id);
    setEditCode(nameOf(c));
    setEditError("");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError("");
  };

  const CategoryCard = ({ c }: { c: any }) => (
    <div
      key={c?.id}
      className={`group hover:bg-secondary/60 transition-colors ${
        !c?.isActive ? "opacity-60" : ""
      }`}
    >
      <div className="px-1 py-2">
        <div className="flex items-center justify-between">
          <div className="flex min-w-0 items-center space-x-2 flex-1">
            <div
              className={`w-6 h-6 rounded-md flex items-center justify-center ${
                c?.kind === 2
                  ? "bg-[hsl(var(--negative)/0.15)] text-[hsl(var(--negative))]"
                  : "bg-[hsl(var(--positive)/0.15)] text-[hsl(var(--positive))]"
              } ${!c?.isActive ? "opacity-50" : ""}`}
            >
              <CategoryIcon name={nameOf(c)} income={c.kind===1} />
            </div>
            <div className="flex-1 min-w-0">
              {editingId === c?.id ? (
                <div className="space-y-1">
                  <input
                    className={`w-full px-2 py-1 rounded text-sm font-medium text-foreground focus:ring-2 focus:ring-[hsl(var(--info))] focus:border-transparent transition-colors ${
                      editError
                        ? "border border-[hsl(var(--negative))] bg-[hsl(var(--negative)/0.08)]"
                        : "border border-[hsl(var(--info))] bg-[hsl(var(--info)/0.08)]"
                    }`}
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        updateMut.mutate({
                          id: c.id as string,
                          code: editCode,
                          isActive: c.isActive,
                        });
                      } else if (e.key === 'Escape') {
                        cancelEdit();
                      }
                    }}
                    onBlur={() => {
                      if (editCode.trim() && editCode !== nameOf(c)) {
                        updateMut.mutate({
                          id: c.id as string,
                          code: editCode,
                          isActive: c.isActive,
                        });
                      } else {
                        cancelEdit();
                      }
                    }}
                    autoFocus
                  />
                  {editError && (
                    <div className="text-xs text-[hsl(var(--negative))]">{editError}</div>
                  )}
                </div>
              ) : (
                <div 
                  className={`font-medium text-sm cursor-pointer transition-colors px-1 py-0.5 rounded truncate ${
                    c?.isActive
                      ? "text-foreground hover:text-[hsl(var(--info))] hover:bg-[hsl(var(--info)/0.08)]"
                      : "text-muted-foreground hover:text-foreground hover:bg-[hsl(var(--info)/0.08)]"
                  }`}
                  onClick={() => startEdit(c)}
                  title={`${nameOf(c) || t("untitled")} (${c?.isActive ? t("active") : t("inactive")})`}
                >
                  {nameOf(c) || t("untitled")}
                </div>
              )}
            </div>
          </div>
          
          <div className="flex items-center gap-1 text-muted-foreground">
            <button
              className="size-8 sm:size-7 rounded-md hover:bg-secondary hover:text-foreground flex items-center justify-center"
              onClick={() => startEdit(c)}
              title={tc("edit")}
            >
              <Icon name="edit" size={14} />
            </button>
            <button
              className="size-8 sm:size-7 rounded-md hover:bg-secondary hover:text-[hsl(var(--negative))] flex items-center justify-center"
              onClick={() => setDeleteTargetId(c?.id)}
              title={tc("delete")}
              disabled={deleteMut.isPending}
            >
              {deleteMut.isPending ? (
                <div className="w-2.5 h-2.5 border border-muted-foreground/60 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Icon name="trash" size={14} />
              )}
            </button>
            <button
              className="size-8 sm:size-7 rounded-md hover:bg-secondary hover:text-[hsl(var(--positive))] flex items-center justify-center"
              onClick={() => toggleActiveMut.mutate({ id: c.id, isActive: !c.isActive })}
              disabled={toggleActiveMut.isPending}
              title={c?.isActive ? t("deactivate") : t("activate")}
            >
              {toggleActiveMut.isPending ? (
                <div className="w-2.5 h-2.5 border border-muted-foreground/60 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Icon name={c?.isActive ? "eye-off" : "eye"} size={14} />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  const QuickAddForm = ({ 
    kind, 
    code, 
    setCode, 
    mutation,
    inputRef,
  }: { 
    kind: number; 
    code: string; 
    setCode: (code: string) => void; 
    mutation: any;
    inputRef: React.RefObject<HTMLInputElement | null>;
  }) => {
    const [localCode, setLocalCode] = useState(code);
    const _prevCodeRef = React.useRef<string>(code);
    
    // Sync local state with parent state
    React.useEffect(() => {
      setLocalCode(code);
    }, [code]);

    // No internal focus effect; parent controls focus explicitly via ref

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (localCode.trim()) {
        setCode(localCode.trim());
        mutation.mutate(localCode.trim());
      }
    };

    return (
      <div className="bg-secondary/40 rounded-md border border-dashed border-border/60">
        <div className="p-2">
          <form
            className="flex gap-2"
            onSubmit={handleSubmit}
          >
            <input
              ref={inputRef}
              className="input flex-1 bg-background/40"
              value={localCode}
              onChange={(e) => setLocalCode(e.target.value)}
              placeholder={kind === 2 ? t("addExpenseCategory") : t("addIncomeCategory")}
              autoComplete="off"
            />
            <Button
              type="submit"
              loading={mutation.isPending}
              className="px-3 text-xs"
              disabled={!localCode.trim()}
              onMouseDown={(e: any) => e.preventDefault()}
            >
              {mutation.isPending ? tc("saving") : tc("add")}
            </Button>
          </form>
          {mutation.error && (
            <div className="mt-1 text-xs text-[hsl(var(--negative))]">
              {(mutation.error as any).message}
            </div>
          )}
        </div>
      </div>
    );
  };

  const CategorySection = ({ 
    title, 
    icon, 
    iconColor, 
    categories, 
    emptyTitle, 
    emptyDescription, 
    quickAddForm 
  }: {
    title: string;
    icon: "trending-down" | "trending-up";
    iconColor: string;
    categories: any[];
    emptyTitle: string;
    emptyDescription: string;
    quickAddForm: React.ReactNode;
  }) => (
    <div className="card space-y-3 p-4 sm:p-5">
      <div className="flex items-center space-x-2">
        <div className={`w-6 h-6 rounded-md flex items-center justify-center ${iconColor}`}>
          <Icon name={icon} size={14} className="text-card" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <p className="text-xs text-muted-foreground">
            {categories.length} {categories.length === 1 ? t("category") : t("categories")}
          </p>
        </div>
      </div>
      
      <div className="divide-y divide-border">
        {categories.length === 0 ? (
          <div className={`${surfaceCard} text-center p-4`}>
            <div className="w-8 h-8 mx-auto mb-2 rounded-full bg-[hsl(var(--muted)/0.6)] flex items-center justify-center">
              <Icon name="categories" size={16} className="text-muted-foreground" />
            </div>
            <h3 className="text-sm font-medium text-foreground mb-1">{emptyTitle}</h3>
            <p className="text-xs text-muted-foreground">{emptyDescription}</p>
          </div>
        ) : (
          categories.map((c: any) => (
            <CategoryCard key={c.id} c={c} />
          ))
        )}
        
        {quickAddForm}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-4">
        {/* Header */}
        <div className="mb-4">
          <p className="text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>

        {/* Content */}
        {isLoading && (
          <div className="flex items-center justify-center py-8">
            <LoadingSpinner text={tc("loading")} />
          </div>
        )}

        {error && (
          <div className="bg-[hsl(var(--negative)/0.1)] border border-[hsl(var(--negative)/0.4)] rounded-md p-3 mb-4">
            <div className="flex items-center space-x-2 text-[hsl(var(--negative))]">
              <Icon name="alert-circle" size={14} className="text-[hsl(var(--negative))]" />
              <span className="text-sm">{(error as any).message}</span>
            </div>
          </div>
        )}

        {!isLoading && !error && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Expense Categories */}
            <CategorySection
              title={t("expenseCategories")}
              icon="trending-down"
              iconColor="bg-[hsl(var(--negative))]"
              categories={expenseCategories}
              emptyTitle={t("noExpenseCategories")}
              emptyDescription={t("noExpenseCategoriesDescription")}
              quickAddForm={
                <QuickAddForm
                  kind={2}
                  code={newExpenseCode}
                  setCode={setNewExpenseCode}
                  mutation={createExpenseMut}
                  inputRef={expenseInputRef}
                />
              }
            />

            {/* Income Categories */}
            <CategorySection
              title={t("incomeCategories")}
              icon="trending-up"
              iconColor="bg-[hsl(var(--positive))]"
              categories={incomeCategories}
              emptyTitle={t("noIncomeCategories")}
              emptyDescription={t("noIncomeCategoriesDescription")}
              quickAddForm={
                <QuickAddForm
                  kind={1}
                  code={newIncomeCode}
                  setCode={setNewIncomeCode}
                  mutation={createIncomeMut}
                  inputRef={incomeInputRef}
                />
              }
            />
          </div>
        )}

        <ConfirmDialog
          open={deleteTargetId !== null}
          message={t("confirmDelete")}
          confirmLabel={tc("delete")}
          loading={deleteMut.isPending}
          onConfirm={() => deleteTargetId && deleteMut.mutate(deleteTargetId)}
          onCancel={() => setDeleteTargetId(null)}
        />
      </div>
    </div>
  );
}

export default function CategoriesPage() {
  const tenant = useAssetTenant();
  return tenant ? <CategoriesInner key={tenant} tenant={tenant} /> : null;
}
