import {NextRequest, NextResponse} from 'next/server';

const SUPPORTED = ['en', 'ru'];

export default function middleware(req: NextRequest) {
  const {pathname} = req.nextUrl;
  // Keep the bot link on the original origin, including in Telegram's browser.
  const language = req.nextUrl.searchParams.get("lang");
  if ((pathname === "/oauth/auth" || pathname === "/register") && (language === "en" || language === "ru")) {
    req.cookies.set("NEXT_LOCALE", language);
    const res = NextResponse.next({request: {headers: req.headers}});
    res.cookies.set("NEXT_LOCALE", language, {path: "/"});
    res.headers.set("X-NEXT-INTL-LOCALE", language);
    return res;
  }
  // Handle explicit locale prefix by redirecting to unprefixed path and set cookie
  const m = pathname.match(/^\/(en|ru)(\/.*)?$/);
  if (m) {
    const loc = m[1];
    const rest = m[2] ?? '';
    const url = req.nextUrl.clone();
    url.pathname = rest || '/';
    const res = NextResponse.redirect(url);
    res.cookies.set('NEXT_LOCALE', loc, {path: '/'});
    res.headers.set('X-NEXT-INTL-LOCALE', loc);
    return res;
  }
  // Otherwise, ensure intl header is present based on cookie or default
  const locCookie = req.cookies.get('NEXT_LOCALE')?.value;
  const locale = SUPPORTED.includes(locCookie ?? '') ? (locCookie as string) : 'en';
  const res = NextResponse.next();
  res.headers.set('X-NEXT-INTL-LOCALE', locale);
  return res;
}

export const config = {
  matcher: [
    '/((?!api|_next|.*\\..*).*)'
  ]
};


