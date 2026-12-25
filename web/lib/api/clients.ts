// @ts-nocheck
import type { Transport } from "@connectrpc/connect";
import { createClient } from "@connectrpc/connect";

import { OAuthService } from "../../proto/budget/v1/oauth_pb";
import { AuthService } from "../../proto/budget/v1/auth_pb";
import { UserService } from "../../proto/budget/v1/user_pb";
import { TenantService } from "../../proto/budget/v1/tenant_pb";
import { CategoryService } from "../../proto/budget/v1/category_pb";
import { TransactionService } from "../../proto/budget/v1/transaction_pb";
import { ReportService } from "../../proto/budget/v1/report_pb";
import { FxService } from "../../proto/budget/v1/fx_pb";
import { ImportService } from "../../proto/budget/v1/import_pb";
import { InvestmentNAVService } from "../../proto/budget/v1/investment_nav_pb";
import { MarketDataService } from "../../proto/budget/v1/market_data_pb";
import { InvestmentService } from "../../proto/budget/v1/investment_pb";
import { InvestmentImportService } from "../../proto/budget/v1/investment_import_pb";
import { RecurringPaymentService } from "../../proto/budget/v1/recurring_payment_pb";
import { AssetService } from "../../proto/budget/v1/asset_pb";
import { CurrencyExchangeService } from "../../proto/budget/v1/currency_exchange_pb";

export function createClients(transport: Transport) {
  return {
    recurringPayment: createClient(RecurringPaymentService as any, transport),
    investmentNAV: createClient(InvestmentNAVService as any, transport),
    marketData: createClient(MarketDataService as any, transport),
    investment: createClient(InvestmentService as any, transport),
    investmentImport: createClient(InvestmentImportService as any, transport),
    asset: createClient(AssetService as any, transport),
    oauth: createClient(OAuthService, transport),
    auth: createClient(AuthService as any, transport),
    user: createClient(UserService as any, transport),
    tenant: createClient(TenantService as any, transport),
    category: createClient(CategoryService as any, transport),
    transaction: createClient(TransactionService as any, transport),
    report: createClient(ReportService as any, transport),
    fx: createClient(FxService as any, transport),
    importSvc: createClient(ImportService as any, transport),
    currencyExchange: createClient(CurrencyExchangeService as any, transport),
  } as const;
}

