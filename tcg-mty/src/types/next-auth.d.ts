import type { DefaultSession } from "next-auth";

type AppRole = "BUYER" | "SELLER" | "STORE_STAFF" | "SUPER_ADMIN";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: AppRole;
      storeId: string | null;
      handle: string | null;
    } & DefaultSession["user"];
  }
}
