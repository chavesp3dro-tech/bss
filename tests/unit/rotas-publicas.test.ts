import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const destroySession = vi.fn(async () => {});
vi.mock("@/server/auth/session", () => ({ destroySession }));

describe("/sair", () => {
  it("GET (endereço digitado) leva para /entrar sem sair da conta", async () => {
    const { GET } = await import("@/app/sair/route");
    const res = await GET(new NextRequest("https://ge.test/sair"));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/entrar");
    expect(destroySession).not.toHaveBeenCalled();
  });

  it("POST (botão Sair) encerra a sessão e leva para /entrar", async () => {
    const { POST } = await import("@/app/sair/route");
    const res = await POST(new NextRequest("https://ge.test/sair", { method: "POST" }));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/entrar");
    expect(destroySession).toHaveBeenCalledTimes(1);
  });
});

describe("página 404", () => {
  it("tem título próprio", async () => {
    const { metadata } = await import("@/app/not-found");
    expect(metadata.title).toEqual({ absolute: "Página não encontrada · Gê" });
  });
});
