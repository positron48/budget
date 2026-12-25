"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { authStore } from "@/lib/auth/store";
import { useSession } from "@/lib/session";
import Landing from "./Landing";

export function AppEntry({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { authorized } = useSession();
  if (pathname === "/") return authorized ? children : <Landing />;
  if (["/login", "/register", "/oauth/auth"].includes(pathname)) return children;
  // This route has its own Protected boundary after the server's notFound check.
  if (pathname === "/investments" || pathname.startsWith("/investments/")) return children;
  return <Protected>{children}</Protected>;
}

export default function Protected({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { authorized } = useSession();
  useEffect(() => {
    if (!authorized && !authStore.getAccess()) router.replace("/login");
  }, [router, authorized]);
  return authorized ? children : null;
}
