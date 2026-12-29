import {
  Code,
  ConnectError,
  createClient,
  type Interceptor,
} from "@connectrpc/connect";
import { createGrpcWebTransport } from "@connectrpc/connect-web";
import { LocalBudget, namespace, transient } from "./offline";
import { OAuthService } from "../../web/proto/budget/v1/oauth_pb";
import { UserService } from "../../web/proto/budget/v1/user_pb";
import { CurrencyExchangeService } from "../../web/proto/budget/v1/currency_exchange_pb";
import { AuthService } from "../../web/proto/budget/v1/auth_pb";
import { TenantService } from "../../web/proto/budget/v1/tenant_pb";
import { AssetService } from "../../web/proto/budget/v1/asset_pb";
import {
  CategoryService,
  type Category,
} from "../../web/proto/budget/v1/category_pb";
import { TransactionService } from "../../web/proto/budget/v1/transaction_pb";
import { ReportService } from "../../web/proto/budget/v1/report_pb";
import { CategoryKind } from "../../web/proto/budget/v1/common_pb";
import {
  Kind,
  type Choice,
  type Currency,
  type Imported,
  hash,
  keyName,
  identifyTemplates,
  choices,
  localDate,
  matchChoice,
  period,
  stamp,
} from "./model";

declare global {
  interface Window {
    Pocket: {
      read(): string;
      readData(key: string): string | null;
      writeData(key: string, value: string): boolean;
      takeLink(): string;
      telegram(): void;
      pasteLink(): void;
      write(data: string): boolean;
      login(): void;
      version(): string;
      check(): void;
      install(): void;
    };
    linkReceived?: (status: string) => void;
    pasted?: (link: string) => void;
    google?: (token: string) => void;
    goBack?: () => boolean;
    resumeApp?: () => void;
    updateStatus?: (value: string) => void;
  }
}
export type Session = {
  access: string;
  refresh: string;
  tenant: string;
  email: string;
  currency: Currency;
};
export function readSession(): Session | null {
  try {
    const session = JSON.parse(window.Pocket.read());
    if (session) namespace(session.access, session.tenant);
    return session;
  } catch {
    return null;
  }
}

export function save(session: Session | null) {
  if (!window.Pocket.write(session ? JSON.stringify(session) : ""))
    throw Error("Не удалось сохранить вход на устройстве");
}

const options = { baseUrl: "/grpc", defaultTimeoutMs: 25000 };
const auth = createClient(AuthService, createGrpcWebTransport(options));
export async function login(idToken: string): Promise<Session> {
  const { tokens, user, tenant, memberships } = await auth.googleAuth({
    idToken,
    locale: "ru",
  });
  const selected =
    memberships.find((m) => m.isDefault)?.tenant ||
    memberships[0]?.tenant ||
    tenant;
  if (!selected || !tokens?.accessToken || !tokens.refreshToken)
    throw Error("Не удалось открыть бюджет");
  return {
    access: tokens.accessToken,
    refresh: tokens.refreshToken,
    tenant: selected.id,
    email: user?.email || "",
    currency: "RUB",
  };
}

export function problem(e: unknown) {
  if (e instanceof ConnectError) {
    if (/rate|fx|курс/i.test(e.rawMessage))
      return "Нет курса на выбранную дату. Проверьте курсы в Budget.";
    if (e.code === Code.Unauthenticated) return "Войдите в Budget ещё раз";
    if (e.code === Code.PermissionDenied)
      return "Для этого действия не хватает прав в бюджете";
    if (e.code === Code.AlreadyExists || e.code === Code.FailedPrecondition)
      return "Проверьте запись и обновите данные. Возможно, она уже изменена.";
    if (e.code === Code.InvalidArgument)
      return "Budget не принял данные. Проверьте сумму, дату и категорию.";
    return "Не удалось связаться с Budget. Проверьте интернет и повторите попытку.";
  }
  return e instanceof Error ? e.message : "Не удалось выполнить действие";
}

export function connect(session: Session, expired: () => void) {
  let refreshing: Promise<void> | undefined;
  const tenant = session.tenant;
  const local = new LocalBudget(namespace(session.access, tenant));
  const sameSession = () => {
    const current = readSession();
    return current?.refresh === session.refresh && current.tenant === tenant;
  };
  const renew = async () => {
    try {
      const { tokens } = await auth.refreshToken({
        refreshToken: session.refresh,
      });
      if (!tokens?.accessToken) throw Error("Не удалось обновить вход");
      if (!sameSession()) throw Error("Сеанс уже изменился");
      session.access = tokens.accessToken;
      session.refresh = tokens.refreshToken || session.refresh;
      save(session);
    } catch (e) {
      if (
        e instanceof ConnectError &&
        e.code === Code.Unauthenticated &&
        sameSession()
      )
        expired();
      throw e;
    }
  };
  const signed: Interceptor = (next) => async (req) => {
    if (!sameSession()) throw Error("Сеанс уже изменился");
    const token = session.access;
    req.header.set("authorization", "Bearer " + token);
    req.header.set("x-tenant-id", tenant);
    try {
      return await next(req);
    } catch (e) {
      if (!(e instanceof ConnectError) || e.code !== Code.Unauthenticated)
        throw e;
      if (token === session.access)
        await (refreshing ??= renew().finally(() => {
          refreshing = undefined;
        }));
      req.header.set("authorization", "Bearer " + session.access);
      return next(req);
    }
  };
  const transport = createGrpcWebTransport({
    ...options,
    interceptors: [signed],
  });
  const user = createClient(UserService, transport);
  const oauth = createClient(OAuthService, transport);
  const exchange = createClient(CurrencyExchangeService, transport);
  const assets = createClient(AssetService, transport);
  const transactions = createClient(TransactionService, transport);
  const categories = createClient(CategoryService, transport);
  const reports = createClient(ReportService, transport);
  const tenants = createClient(TenantService, transport);

  function base() {
    return local.read("base", async () => {
      const list = (kind: CategoryKind) =>
        categories.listCategories({
          kind,
          locale: "ru",
          includeInactive: true,
        });
      const [income, expense, memberships, options] = await Promise.all([
        list(CategoryKind.INCOME),
        list(CategoryKind.EXPENSE),
        tenants.listMyTenants({}),
        assets.listTransactionAccounts({}).catch((e) => {
          if (e instanceof ConnectError && e.code === Code.PermissionDenied)
            return { accounts: [] };
          throw e;
        }),
      ]);
      const current = memberships.memberships.find(
        (m) => m.tenant?.id === tenant,
      )?.tenant;
      if (!current) {
        local.clearCache();
        throw Error("Этот бюджет недоступен. Войдите заново.");
      }
      return {
        categories: await identifyTemplates([
          ...income.categories,
          ...expense.categories,
        ]),
        tenants: memberships.memberships,
        current,
        accounts: options.accounts,
      };
    });
  }
  async function categoryId(type: Kind, choice: Choice, known: Category[]) {
    if (choice.id) return choice.id;
    const existing = matchChoice(type, choice.name, known);
    if (existing.id) return existing.id;
    if (
      choices(type, known, true).some(
        (c) => c.id && keyName(c.name) === keyName(choice.name),
      )
    )
      throw Error("Категория скрыта. Сначала верните её в разделе «Ещё».");
    const kind =
      type === Kind.INCOME ? CategoryKind.INCOME : CategoryKind.EXPENSE;
    const code =
      choice.code !== "custom"
        ? choice.code
        : "pocket_" +
          (await hash(type + "-" + keyName(choice.name))).slice(0, 20);
    // Creation may have succeeded before a timeout or during an earlier partial import.
    let category: Category | undefined;
    try {
      category = (
        await categories.createCategory({
          kind,
          code,
          isActive: true,
          translations: [{ locale: "ru", name: choice.name }],
        })
      ).category;
    } catch (e) {
      if (transient(e)) throw e;
      const current = await categories.listCategories({ kind, locale: "ru" });
      category = current.categories.find((c) => c.code === code && c.isActive);
      if (!category) throw e;
    }
    if (!category?.id) throw Error("Не удалось создать категорию");
    known.push(category);
    return category.id;
  }
  async function history(date: Date, page: number) {
    return local.read("history/" + period(date).getTime() + "/" + page, () =>
      transactions.listTransactions({
        page: { page, pageSize: 50, sort: "occurred_at desc" },
        dateRange: { from: stamp(period(date)), to: stamp(period(date, 1)) },
      }),
    );
  }
  async function summary(date: Date, currency: Currency) {
    return local.read(
      "summary/" + period(date).getTime() + "/" + currency,
      () =>
        reports.getMonthlySummary({
          year: date.getFullYear(),
          month: date.getMonth() + 1,
          locale: "ru",
          targetCurrencyCode: currency,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
          timezoneOffsetMinutes: date.getTimezoneOffset(),
        }),
    );
  }
  async function year(date: Date, currency: Currency) {
    const y = date.getFullYear();
    return local.read("year/" + y + "/" + currency, () =>
      reports.getSummaryReport({
        fromDate: y + "-01-01",
        toDate: y + "-12-31",
        locale: "ru",
        timezoneOffsetMinutes: new Date(y, 0, 1).getTimezoneOffset(),
        targetCurrencyCode: currency,
      }),
    );
  }
  const overview = (currency: Currency) =>
    local.read("overview/" + currency, () =>
      assets.getOverview({ targetCurrencyCode: currency }),
    );
  function sync(known: Category[], retry = false) {
    const list = [...known];
    return local.flush(
      (row) => categoryId(row.type, row.choice, list),
      (row) =>
        transactions.createTransaction({
          type: row.type,
          requestKey: row.requestKey,
          categoryId: row.choice.id,
          amount: { minorUnits: BigInt(row.units), currencyCode: row.currency },
          occurredAt: stamp(new Date(row.time)),
          comment: row.comment,
          assetAccountId: row.account,
          useDefaultAssetAccount: false,
        }),
      problem,
      retry,
    );
  }
  async function importRow(row: Imported, known: Category[]) {
    const categoryIdValue = await categoryId(
      row.type,
      matchChoice(row.type, row.category, known),
      known,
    );
    const comment = [
      row.comment,
      row.account && "Счёт в Money Manager — " + row.account,
    ]
      .filter(Boolean)
      .join(" · ");
    return transactions.createTransaction({
      type: row.type,
      categoryId: categoryIdValue,
      amount: { minorUnits: row.amount, currencyCode: row.currency },
      occurredAt: stamp(localDate(row.date)),
      comment,
      requestKey: row.key,
      useDefaultAssetAccount: false,
    });
  }
  return {
    local,
    base,
    overview,
    sync,
    user,
    oauth,
    exchange,
    assets,
    categories,
    tenants,
    transactions,
    summary,
    history,
    year,
    categoryId,
    importRow,
  };
}
export type Api = ReturnType<typeof connect>;
