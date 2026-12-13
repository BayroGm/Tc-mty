import "server-only";
import { NextResponse } from "next/server";
import { DomainError, LedgerError } from "@/lib/ledger";
import { AuthorizationError } from "@/lib/session";

/** Maps domain/authorization errors to JSON responses for route handlers. */
export async function handleApi<T>(fn: () => Promise<T>, status = 200) {
  try {
    return NextResponse.json(await fn(), { status });
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof DomainError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof LedgerError) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error("[api]", error);
    return NextResponse.json({ error: "Error interno." }, { status: 500 });
  }
}

export async function readJson<T>(request: Request): Promise<Partial<T>> {
  return ((await request.json().catch(() => null)) ?? {}) as Partial<T>;
}
