import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { create } from "@bufbuild/protobuf";
import { afterEach, expect, it, vi } from "vitest";
import TransactionSplitDialog from "@/app/transactions/TransactionSplitDialog";
import { TransactionSchema } from "@/proto/budget/v1/transaction_pb";
import { CategorySchema } from "@/proto/budget/v1/category_pb";
import { CategoryKind } from "@/proto/budget/v1/common_pb";
import en from "@/i18n/en.json";

vi.unmock("next-intl");
const setTransactionSplit = vi.hoisted(() => vi.fn());
vi.mock("@/app/providers", () => ({ useClients: () => ({ transaction: { setTransactionSplit } }) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function mount(split = false) {
  const purchase = create(TransactionSchema, {
    id: "receipt", categoryId: "Food", comment: "Store", amount: { currencyCode: "EUR", minorUnits: 6400n },
    splitVersion: split ? 1n : 0n, categoryParts: split ? [{ categoryId: "Household", minorUnits: 1500n }] : [],
  });
  const categories = ["Food", "Household", "Clothing"].map(id => create(CategorySchema, { id, code: id, kind: CategoryKind.EXPENSE, isActive: true }));
  const onSaved = vi.fn();
  render(<NextIntlClientProvider locale="en" messages={en}><QueryClientProvider client={new QueryClient()}>
    <TransactionSplitDialog purchase={purchase} categories={categories} onClose={() => {}} onSaved={onSaved} />
  </QueryClientProvider></NextIntlClientProvider>);
  return onSaved;
}

it("takes only the second amount and previews the original remainder before saving", async () => {
  const done = mount();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "Household" } });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "64" } });
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.change(input, { target: { value: "15" } });
  expect(screen.getByText(/Remaining in Food/)).toHaveTextContent("49.00");
  expect(setTransactionSplit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(setTransactionSplit).toHaveBeenCalledWith(expect.objectContaining({ id: "receipt", expectedVersion: 0n, categoryParts: [{ categoryId: "Household", minorUnits: 1500n }] }));
});

it("puts the full amount back into the original category when the second row is removed", async () => {
  const done = mount(true);
  fireEvent.click(screen.getByRole("button", { name: "Remove row" }));
  expect(screen.getByText(/Remaining in Food/)).toHaveTextContent("64.00");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(setTransactionSplit).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 1n, categoryParts: [] }));
});
