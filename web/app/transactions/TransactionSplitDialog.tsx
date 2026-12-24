"use client";

import { useMoneyFormatter } from "@/components/AmountVisibility";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Button, Modal } from "@/components";
import { useClients } from "@/app/providers";
import { assetAmountInput, assetMoney, parseAssetAmount } from "@/lib/assets";
import type { Transaction } from "@/proto/budget/v1/transaction_pb";
import type { Category } from "@/proto/budget/v1/category_pb";
import { CategoryKind } from "@/proto/budget/v1/common_pb";

import { categoryLabel } from "@/lib/transaction-categories";

export default function TransactionSplitDialog({ purchase, categories, onClose, onSaved }: {
  purchase: Transaction; categories: Category[]; onClose: () => void; onSaved: () => void;
}) {
  const displayAssetMoney = useMoneyFormatter(assetMoney);
  const t = useTranslations("transactions"), locale = useLocale();
  const { transaction } = useClients();
  const cache = useQueryClient();
  const original = purchase.amount!;
  const options = categories.filter(c => c.kind === CategoryKind.EXPENSE && c.id !== purchase.categoryId && (c.isActive || purchase.categoryParts.some(p => p.categoryId === c.id)));
  const [rows, setRows] = useState(() => purchase.categoryParts.length
    ? purchase.categoryParts.map(p => ({ category: p.categoryId, amount: assetAmountInput(p.minorUnits) }))
    : [{ category: "", amount: "" }]);
  const amounts = rows.map(r => { try { return parseAssetAmount(r.amount, true); } catch { return 0n; } });
  const remainder = original.minorUnits - amounts.reduce((sum, n) => sum + n, 0n);
  const valid = (rows.length > 0 || purchase.categoryParts.length > 0) && remainder > 0n && rows.every((r, i) => r.category && amounts[i] > 0n) &&
    new Set(rows.map(r => r.category)).size === rows.length;
  const attempt = useRef({ signature: "", key: "" });
  const save = useMutation({
    mutationFn: async () => {
      const signature = JSON.stringify(rows);
      if (attempt.current.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
      await transaction.setTransactionSplit({ id: purchase.id, expectedVersion: purchase.splitVersion,
        categoryParts: rows.map((r, i) => ({ categoryId: r.category, minorUnits: amounts[i] })), requestKey: attempt.current.key });
    },
    onSuccess: onSaved,
    onError: () => cache.invalidateQueries({ queryKey: ["transactions"] }),
  });
  const update = (index: number, patch: Partial<typeof rows[number]>) =>
    setRows(prev => prev.map((r, i) => i === index ? { ...r, ...patch } : r));
  return <Modal open title={t("splitReceipt")} maxWidthClass="max-w-md" onClose={() => { if (!save.isPending) onClose(); }}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
      <p className="font-semibold">{purchase.comment} · {displayAssetMoney(original.minorUnits, original.currencyCode, locale)}</p>
      {rows.map((row, i) => <div key={i} className="space-y-2 rounded-md border border-border p-3">
        <label className="block">{t("splitOtherCategory")}
          <select className="input" required value={row.category} onChange={e => update(i, { category: e.target.value })}>
            <option value="">{t("chooseSplitCategory")}</option>
            {row.category && !options.some(c => c.id === row.category) && <option value={row.category}>{categoryLabel(categories, row.category, locale)}</option>}
            {options.filter(c => c.id === row.category || !rows.some(r => r.category === c.id)).map(c =>
              <option key={c.id} value={c.id}>{categoryLabel(categories, c.id, locale)}</option>)}
          </select>
        </label>
        <label className="block">{t("splitAmount")} ({original.currencyCode})
          <input className="input" required inputMode="decimal" value={row.amount} onChange={e => update(i, { amount: e.target.value })} />
        </label>
        <button type="button" className="text-sm underline" onClick={() => setRows(prev => prev.filter((_, n) => n !== i))}>{t("removeSplitPart")}</button>
      </div>)}
      {options.length > rows.length && <Button type="button" variant="outline" onClick={() => setRows([...rows, { category: "", amount: "" }])}>{t("addSplitCategory")}</Button>}
      <p aria-live="polite">{t("splitRemainder", { category: categoryLabel(categories, purchase.categoryId, locale), amount: displayAssetMoney(remainder, original.currencyCode, locale) })}</p>
      {remainder <= 0n && <p role="alert">{t("splitTooLarge")}</p>}
      {save.isError && <p role="alert">{t("splitFailed")}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>{t("cancel")}</Button>
        <Button type="submit" disabled={!valid || save.isPending}>{t("save")}</Button>
      </div>
    </form>
  </Modal>;
}
