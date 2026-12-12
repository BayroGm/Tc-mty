import { NextResponse, type NextRequest } from "next/server";
import { COUNTER_ROLES, authorizeApi } from "@/lib/session";
import { handleApi } from "@/lib/api";
import { LedgerError } from "@/lib/ledger";
import { ensureStoreAccount, resolveManagedStore } from "@/lib/stores";
import { CSV_TEMPLATE, MAX_CSV_BYTES, importStoreInventory } from "@/lib/store-import";

/** Downloads the CSV template. */
export async function GET() {
  return new NextResponse(`﻿${CSV_TEMPLATE}\r\n`, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="plantilla-inventario-tcgmty.csv"' },
  });
}

/**
 * Imports a store inventory CSV for the caller's store (STORE_STAFF) or `?store=slug` (SUPER_ADMIN).
 * Accepts multipart/form-data with a `file` field or a raw text/csv body. `?dryRun=1` validates without writing.
 */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi(COUNTER_ROLES);
    const params = request.nextUrl.searchParams;
    const store = await resolveManagedStore(user, params.get("store"));
    const contentType = request.headers.get("content-type") ?? "";
    let text: string;
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw new LedgerError("Adjunta el archivo CSV en el campo 'file'.");
      if (file.size > MAX_CSV_BYTES) throw new LedgerError("El archivo supera 1 MB.");
      text = await file.text();
    } else {
      text = await request.text();
      if (text.length > MAX_CSV_BYTES) throw new LedgerError("El archivo supera 1 MB.");
    }
    if (!text.trim()) throw new LedgerError("El archivo está vacío.");
    const account = await ensureStoreAccount(store.id);
    const result = await importStoreInventory({ storeId: store.id, accountUserId: account.id, text, dryRun: params.get("dryRun") === "1" });
    return { store: { id: store.id, name: store.name }, ...result };
  });
}
