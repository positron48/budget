"use client";

import { useMoneyFormatter } from "@/components/AmountVisibility";
import { useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useClients } from "@/app/providers";
import { Button, Modal } from "@/components";
import AssetAccountSelect from "@/components/assets/AssetAccountSelect";
import { assetAmountInput, assetMoney, assetTimestamp, localAssetTime, parseAssetAmount } from "@/lib/assets";
import type { Transaction } from "@/proto/budget/v1/transaction_pb";

import type { Category } from "@/proto/budget/v1/category_pb";
import { categoryLabel } from "@/lib/transaction-categories";

export default function PurchaseRefundDialog({ purchase, categories = [], onClose, onSaved }: {
  categories?: Category[];
  purchase: Transaction;
  onClose: () => void;
  onSaved: () => void;
}) {
  const displayAssetMoney = useMoneyFormatter(assetMoney);
  const { transaction } = useClients();
  const t = useTranslations("transactions");
  const locale = useLocale();
  const totalRemaining = purchase.amount!.minorUnits - (purchase.refundedMinorUnits ?? 0n);
  const currency = purchase.amount!.currencyCode;
  const [category, setCategory] = useState("");
  const extras = (purchase.categoryParts || []).map(p => ({ id: p.categoryId, left: p.minorUnits - p.refundedMinorUnits }));
  const choices = [{ id: purchase.categoryId, left: totalRemaining - extras.reduce((sum,p) => sum + p.left, 0n) }, ...extras];
  const remaining = choices.find(p => p.id === category)?.left ?? totalRemaining;
  const [amount, setAmount] = useState(() => assetAmountInput(remaining));
  const [date, setDate] = useState(() => localAssetTime());
  const [account, setAccount] = useState(purchase.assetAccountId || "");
  const attempt = useRef({ payload: "", key: "" });
  const save = useMutation({
    mutationFn: async () => {
      let minor: bigint;
      try { minor = parseAssetAmount(amount, true); } catch { throw new Error(t("invalidRefundAmount")); }
      if (minor > remaining) throw new Error(t("invalidRefundAmount"));
      const occurredAt = assetTimestamp(date);
      const payload = JSON.stringify([purchase.id, minor.toString(), date, account, category]);
      if (attempt.current.payload !== payload) attempt.current = { payload, key: crypto.randomUUID() };
      await transaction.createPurchaseRefund({
        purchaseId: purchase.id, amount: { currencyCode: currency, minorUnits: minor }, occurredAt,
        assetAccountId: account, categoryId: category, requestKey: attempt.current.key,
      });
    },
    onSuccess: onSaved,
  });
  return (
    <Modal open title={t("recordRefund")} onClose={() => { if (!save.isPending) onClose(); }} maxWidthClass="max-w-md">
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
        <p>{purchase.comment && <strong>{purchase.comment} · </strong>}{t("remainingRefund", { amount: displayAssetMoney(remaining, currency, locale) })}</p>
        {extras.length > 0 && <label className="block">{t("refundCategory")}
          <select className="input" value={category} onChange={e => {const id=e.target.value; setCategory(id); setAmount(assetAmountInput(choices.find(p=>p.id===id)?.left ?? totalRemaining));}}>
            <option value="">{t("refundProportional")}</option>
            {choices.filter(p=>p.left>0n).map(p=><option key={p.id} value={p.id}>{categoryLabel(categories,p.id,locale)}</option>)}
          </select>
        </label>}
        <label className="block">{t("refundAmount")} ({currency})
          <input className="input" inputMode="decimal" required value={amount} onChange={e => setAmount(e.target.value)} />
        </label>
        <label className="block">{t("refundDate")}
          <input className="input" type="datetime-local" step="1" required max={localAssetTime()} value={date} onChange={e => setDate(e.target.value)} />
        </label>
        <AssetAccountSelect value={account} onChange={setAccount} currency={currency} hint={false} label={t("refundAccount")} />
        {save.isError && <p role="alert" className="text-destructive">{t("refundFailed")} {save.error.message}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" disabled={save.isPending}>{t("save")}</Button>
        </div>
      </form>
    </Modal>
  );
}
