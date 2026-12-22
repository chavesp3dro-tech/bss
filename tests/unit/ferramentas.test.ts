import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const raiz = path.resolve(__dirname, "../..");

describe("npm run db:migrate (scripts/migrate.ts)", () => {
  it("roda como comando em qualquer sistema: sem banco configurado, avisa e sai com erro", () => {
    // Antes, no Windows, a checagem de "é o arquivo principal?" falhava e o comando saía em silêncio, com sucesso.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/(DATABASE_URL|POSTGRES_URL)/.test(k))) as NodeJS.ProcessEnv;
    const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { cwd: raiz, env, encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("✘");
  });
});

describe(".env.example", () => {
  const nomes = [...readFileSync(path.join(raiz, ".env.example"), "utf8").matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]!);
  const arquivos = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? arquivos(p) : /\.(ts|tsx|mjs)$/.test(n) ? [p] : [];
    });
  const codigo = [...arquivos(path.join(raiz, "src")), ...arquivos(path.join(raiz, "scripts"))].map((f) => readFileSync(f, "utf8")).join("\n");

  it("lista os nomes que a configuração precisa", () => {
    for (const n of ["DATABASE_URL", "APP_URL", "CRON_SECRET", "RESEND_API_KEY", "EMAIL_FROM", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID",
      "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "WHATSAPP_ENCRYPTION_KEY", "MAKE_WAITLIST_WEBHOOK_URL", "PLATFORM_ADMIN_USER_IDS", "PLATFORM_ADMIN_EMAILS"])
      expect(nomes).toContain(n);
  });

  it("só tem nomes que o código realmente lê", () => {
    expect(nomes.length).toBeGreaterThan(10);
    expect(nomes.filter((n) => !new RegExp(`\\b${n}\\b`).test(codigo))).toEqual([]);
  });
});
