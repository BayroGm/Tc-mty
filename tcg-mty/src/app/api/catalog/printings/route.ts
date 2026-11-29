import { NextResponse, type NextRequest } from "next/server";
import { catalogPrintings } from "@/lib/catalog";
import { GAMES, type GameId } from "@/lib/config";

export async function GET(request: NextRequest) {
  const game = request.nextUrl.searchParams.get("game") as GameId | null;
  const name = request.nextUrl.searchParams.get("name") ?? "";
  if (!game || !GAMES.includes(game)) return NextResponse.json({ error: "Juego inválido" }, { status: 400 });
  try {
    return NextResponse.json({ data: await catalogPrintings(game, name) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Error del proveedor" }, { status: 502 });
  }
}
