import { NextResponse, type NextRequest } from "next/server";
import { catalogAutocomplete } from "@/lib/catalog";
import { GAMES, type GameId } from "@/lib/config";

export async function GET(request: NextRequest) {
  const game = request.nextUrl.searchParams.get("game") as GameId | null;
  const q = request.nextUrl.searchParams.get("q") ?? "";
  if (!game || !GAMES.includes(game)) return NextResponse.json({ error: "Juego inválido" }, { status: 400 });
  try {
    return NextResponse.json({ data: await catalogAutocomplete(game, q) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Error del proveedor" }, { status: 502 });
  }
}
