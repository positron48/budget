import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import OAuthAuthPage from "@/app/oauth/auth/page";
import LoginForm from "@/components/LoginForm";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { authStore } from "@/lib/auth/store";

const { googleAuth, replace } = vi.hoisted(() => ({ googleAuth: vi.fn(), replace: vi.fn() }));
const { getMe, generateAuthLink, getVerificationCode } = vi.hoisted(() => ({
  getMe: vi.fn(), generateAuthLink: vi.fn(), getVerificationCode: vi.fn(),
}));
vi.mock("@/app/providers", () => ({ useClients: () => ({
  auth: { googleAuth }, user: { getMe }, oauth: { generateAuthLink, getVerificationCode },
}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({replace}) }));

afterEach(() => {
  cleanup();
  delete window.google;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.mocked(authStore.getActor).mockReset();
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
});

function googleButton() {
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "test-client");
  let signIn: (credential: {credential: string}) => void;
  const renderButton = vi.fn((node: HTMLElement) => {
    const button = document.createElement("button");
    button.textContent = "Continue with Google";
    button.onclick = () => signIn({ credential: "test-id" });
    node.appendChild(button);
  });
  window.google = { accounts: { id: {
    initialize: ({callback}: {callback: typeof signIn}) => { signIn = callback; },
    renderButton,
  } } };
  googleAuth.mockResolvedValue({
    tokens: {accessToken: "access", refreshToken: "refresh"},
    memberships: [{tenant: {id: "other"}}, {tenant: {id: "mine"}, isDefault: true}],
  });
  return renderButton;
}

describe("Google sign-in", () => {
  it("uses the current locale and opens the default budget", async () => {
    const renderButton = googleButton();
    render(<LoginForm />);
    expect(renderButton).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ locale: "en" }));
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(googleAuth).toHaveBeenCalledWith({ idToken: "test-id", locale: "en", tenantName: "" });
    expect(authStore.set).toHaveBeenCalledWith({ accessToken: "access", refreshToken: "refresh", tenantId: "mine" });
  });

  it("reads the optional name at sign-in and keeps the Telegram page open", async () => {
    googleButton();
    const view = render(<GoogleAuthButton stayOnPage />);
    const connected = vi.fn();
    view.rerender(<GoogleAuthButton stayOnPage tenantName="Family" onSuccess={connected} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(authStore.set).toHaveBeenCalled());
    expect(googleAuth).toHaveBeenCalledWith({ idToken: "test-id", locale: "en", tenantName: "Family" });
    expect(connected).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("connects the displayed Telegram account immediately after an explicit Google sign-in", async () => {
    googleButton();
    const key = "x".repeat(43);
    window.history.replaceState(null, "", "/oauth/auth?lang=en#" + key);
    const post = vi.fn()
      .mockResolvedValueOnce(Response.json({ telegramId: "123", username: "test_recipient" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", post);
    vi.mocked(authStore.set).mockImplementationOnce(() => {
      vi.mocked(authStore.getActor).mockReturnValue("member");
    });
    getMe.mockResolvedValue({ user: { id: "member", email: "owner@example.test" } });
    generateAuthLink.mockResolvedValue({ authToken: "a".repeat(64) });
    getVerificationCode.mockResolvedValue({ verificationCode: "012345" });
    render(<QueryClientProvider client={new QueryClient()}><OAuthAuthPage /></QueryClientProvider>);
    await screen.findByText("@test_recipient");
    expect(getMe).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
    await screen.findByRole("heading", { name: "connected" });
    expect(generateAuthLink).toHaveBeenCalledWith({ email: "owner@example.test", telegramUserId: "123" });
    expect(post).toHaveBeenCalledTimes(2);
    expect(JSON.parse(post.mock.calls[1][1].body)).toEqual({ key, token: "a".repeat(64), code: "012345" });
    expect(replace).not.toHaveBeenCalled();
  });

  it("offers a retry if the Google script fails", () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_CLIENT_ID", "test-client");
    render(<LoginForm />);
    fireEvent.error(document.querySelector('script[src*="accounts.google.com"]')!);
    expect(screen.getByRole("button")).toBeVisible();
    expect(screen.getByRole("alert")).toBeVisible();
  });
});
