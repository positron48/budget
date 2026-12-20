"use client";
import { useRef } from "react";
import { useTranslations } from "next-intl";
import NewTransactionForm, { type NewTxFormRef } from "@/app/transactions/NewTransactionForm";
import Button from "./Button";
import Modal from "./Modal";

export default function CreateTransactionDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved?: () => void;
}) {
  const t = useTranslations("transactions");
  const tc = useTranslations("common");
  const form = useRef<NewTxFormRef>(null);
  return (
    <Modal
      open
      title={t("newTransaction")}
      onClose={onClose}
      maxWidthClass="max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button id="new-tx-save" onClick={() => form.current?.submit()}>
            {tc("save")}
          </Button>
          <Button variant="secondary" id="new-tx-save-more" onClick={() => form.current?.submitAndAddMore()}>
            {t("saveAndAddMore")}
          </Button>
        </>
      }
    >
      <NewTransactionForm ref={form} onClose={onClose} onSaved={() => onSaved?.()} />
    </Modal>
  );
}
