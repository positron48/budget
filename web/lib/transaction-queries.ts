import type { QueryClient } from "@tanstack/react-query";

// A payment, refund or split can affect the same views as a journal edit.
export function refreshTransactionViews(client: QueryClient) {
  const keys = [
    "transactions", "transactionsTotals", "exportTransactions", "payments", "assets",
    "dashboard-monthly", "dashboard-recent", "monthly", "summary", "dateRange",
  ];
  return Promise.all(keys.map(key => client.invalidateQueries({ queryKey: [key] })));
}
