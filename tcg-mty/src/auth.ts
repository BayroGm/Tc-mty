import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Resend from "next-auth/providers/resend";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { db } from "@/lib/db";

const AVATAR_COLORS = ["#f43f5e", "#f59e0b", "#38bdf8", "#22c55e", "#a78bfa", "#fb7185", "#2dd4bf"];

function superAdminEmails() {
  return (process.env.SUPER_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

async function uniqueHandle(base: string) {
  const slug =
    base
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "trainer";
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? slug : `${slug}-${Math.floor(1000 + Math.random() * 9000)}`;
    const taken = await db.user.findUnique({ where: { handle: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  return `${slug}-${Date.now().toString(36)}`;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db as unknown as Parameters<typeof PrismaAdapter>[0]),
  session: { strategy: "database", maxAge: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  trustHost: true,
  pages: { signIn: "/login", verifyRequest: "/login/verificar", error: "/login" },
  providers: [
    Google({ allowDangerousEmailAccountLinking: false }),
    Resend({
      from: process.env.AUTH_EMAIL_FROM ?? "TCG MTY <acceso@tcgmty.mx>",
      maxAge: 60 * 15,
      async sendVerificationRequest({ identifier, url, provider }) {
        const host = new URL(url).host;
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: provider.from,
            to: identifier,
            subject: "Tu enlace de acceso a TCG MTY",
            text: `Entra a TCG MTY con este enlace (válido 15 minutos):\n${url}\n\nSi no lo solicitaste, ignora este correo.`,
            html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;background:#0f111a;color:#e7e9f0;border-radius:16px">
<h1 style="font-size:20px;margin:0 0 8px">Entra a TCG MTY</h1>
<p style="color:#a1a1aa;margin:0 0 20px">Usa este botón para iniciar sesión en ${escapeHtml(host)}. El enlace vence en 15 minutos.</p>
<a href="${escapeHtml(url)}" style="display:inline-block;background:#f5c542;color:#07080d;padding:12px 20px;border-radius:12px;font-weight:700;text-decoration:none">Iniciar sesión</a>
<p style="color:#71717a;font-size:12px;margin-top:24px">Si no solicitaste este correo, puedes ignorarlo.</p></div>`,
          }),
        });
        if (!res.ok) throw new Error(`Resend error ${res.status}: ${await res.text()}`);
      },
    }),
  ],
  callbacks: {
    async signIn({ user }) {
      if (!user.id) return true;
      const existing = await db.user.findUnique({ where: { id: user.id }, select: { suspendedAt: true } });
      return !existing?.suspendedAt;
    },
    async session({ session, user }) {
      const dbUser = await db.user.findUnique({ where: { id: user.id }, select: { role: true, storeId: true, handle: true } });
      session.user.id = user.id;
      session.user.role = dbUser?.role ?? "BUYER";
      session.user.storeId = dbUser?.storeId ?? null;
      session.user.handle = dbUser?.handle ?? null;
      return session;
    },
  },
  events: {
    async createUser({ user }) {
      if (!user.id) return;
      const email = user.email?.toLowerCase() ?? "";
      await db.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            handle: await uniqueHandle(user.name ?? email.split("@")[0] ?? "trainer"),
            avatarColor: AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
            role: superAdminEmails().includes(email) ? "SUPER_ADMIN" : "BUYER",
          },
        });
        await tx.wallet.upsert({ where: { userId: user.id! }, create: { userId: user.id! }, update: {} });
      });
    },
    async signIn({ user }) {
      const email = user.email?.toLowerCase();
      if (!user.id || !email || !superAdminEmails().includes(email)) return;
      await db.user.updateMany({ where: { id: user.id, role: { not: "SUPER_ADMIN" } }, data: { role: "SUPER_ADMIN" } });
    },
  },
});
