import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { create } from "@bufbuild/protobuf";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import PurchaseRefundDialog from "@/app/transactions/PurchaseRefundDialog";
import { TransactionSchema } from "@/proto/budget/v1/transaction_pb";
import en from "@/i18n/en.json";

vi.unmock("next-intl");
const createPurchaseRefund = vi.hoisted(() => vi.fn());
vi.mock("@/app/providers", () => ({ useClients: () => ({ transaction: { createPurchaseRefund }, asset: {} }) }));

it("caps the amount, preselects the purchase account and retries the same refund once after a lost response", async () => {
  const purchase = create(TransactionSchema, {
    id: "purchase", comment: "Jacket", assetAccountId: "card", refundedMinorUnits: 1000n,
    amount: { currencyCode: "EUR", minorUnits: 8000n },
  });
  const onSaved = vi.fn();
  createPurchaseRefund.mockRejectedValueOnce(new Error("connection lost")).mockResolvedValueOnce({});
  render(<NextIntlClientProvider locale="en" messages={en}>
    <QueryClientProvider client={new QueryClient()}>
      <PurchaseRefundDialog purchase={purchase} onClose={() => {}} onSaved={onSaved} />
    </QueryClientProvider>
  </NextIntlClientProvider>);
  const input = screen.getByRole("textbox", { name: /Refund amount/ });
  expect(input).toHaveValue("70.00");
  const save = screen.getByRole("button", { name: "Save" });
  fireEvent.change(input, { target: { value: "71" } });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent(en.transactions.invalidRefundAmount);
  expect(createPurchaseRefund).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "25,50" } });
  fireEvent.click(save);
  await screen.findByText(/connection lost/);
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(createPurchaseRefund.mock.calls[0][0]).toMatchObject({ purchaseId: "purchase", amount: { minorUnits: 2550n, currencyCode: "EUR" }, assetAccountId: "card" });
  expect(createPurchaseRefund.mock.calls[1][0]).toEqual(createPurchaseRefund.mock.calls[0][0]);
});
