import { NextResponse, type NextRequest } from "next/server";
import { destroySession } from "@/server/auth/session";

// POST para evitar logout por links/prefetch (CSRF de logout).
export async function POST(request: NextRequest) {
  await destroySession();
  return NextResponse.redirect(new URL("/entrar", request.url), 303);
}

// Endereço digitado na barra (ou link antigo): não sai da conta, só leva para /entrar (quem está logada segue para o painel).
export function GET(request: NextRequest) {
  return NextResponse.redirect(new URL("/entrar", request.url), 303);
}
