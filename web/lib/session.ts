"use client";
import { useSyncExternalStore } from "react";
import { authStore, AUTH_CHANGED_EVENT, TENANT_CHANGED_EVENT } from "./auth/store";

function subscribe(notify: () => void) {
  const events = [AUTH_CHANGED_EVENT, TENANT_CHANGED_EVENT, "storage"];
  events.forEach(event => window.addEventListener(event, notify));
  return () => events.forEach(event => window.removeEventListener(event, notify));
}

export function useSession() {
  const authorized = useSyncExternalStore(subscribe, () => !!authStore.getAccess(), () => false);
  const tenant = useSyncExternalStore(subscribe, () => authStore.getTenant(), () => undefined);
  const actor = useSyncExternalStore(subscribe, () => authStore.getActor(), () => undefined);
  return { authorized, tenant, actor };
}
