import { connection } from "next/server";
import { auth } from "@/auth";
import { AppNav } from "@/components/AppNav";

export async function RoleNav() {
  await connection();
  const session = await auth();
  return <AppNav role={session?.user?.role ?? null} />;
}
