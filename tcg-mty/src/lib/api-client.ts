export type ApiResult<T> = { ok: true; data: T } | { ok: false; message: string; status: number };

/** JSON fetch for the app's route handlers; maps `{ error }` bodies to a message. */
export async function apiRequest<T>(url: string, init: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown } = {}): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) return { ok: false, status: res.status, message: json.error ?? (res.status === 401 ? "Inicia sesión para continuar." : "No se pudo completar la operación.") };
    return { ok: true, data: json };
  } catch {
    return { ok: false, status: 0, message: "Sin conexión. Revisa tu internet e intenta de nuevo." };
  }
}
