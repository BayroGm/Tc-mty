"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { LedgerError, postLedgerEntryForUser } from "@/lib/ledger";
import { validateClabe } from "@/lib/clabe";
import { TAX_REGIMES, validateRfc } from "@/lib/tax";
import { notifications } from "@/lib/notifications";
import { formatMXN } from "@/lib/config";

export type ProfileResult = { ok: boolean; message: string };

export async function updateProfile(input: {
  name: string;
  phone: string;
  notifyWhatsApp: boolean;
  rfc: string;
  taxRegime: string;
  legalName: string;
}): Promise<ProfileResult> {
  const user = await getCurrentUser();
  const name = input.name.trim().slice(0, 60);
  if (name.length < 2) return { ok: false, message: "Escribe tu nombre." };
  const phone = input.phone.replace(/[^\d+]/g, "");
  if (phone && !/^\+?52\d{10}$|^\d{10}$/.test(phone)) return { ok: false, message: "El teléfono debe tener 10 dígitos (México)." };
  let rfc: string | null = null;
  if (input.rfc.trim()) {
    const check = validateRfc(input.rfc);
    if (!check.ok) return { ok: false, message: check.message };
    rfc = check.rfc;
  }
  if (input.taxRegime && !TAX_REGIMES[input.taxRegime]) return { ok: false, message: "Régimen fiscal inválido." };
  if (rfc && !input.taxRegime) return { ok: false, message: "Selecciona tu régimen fiscal." };

  await db.user.update({
    where: { id: user.id },
    data: {
      name,
      phone: phone ? (phone.startsWith("+") ? phone : `+52${phone.slice(-10)}`) : null,
      notifyWhatsApp: Boolean(phone) && input.notifyWhatsApp,
      rfc,
      taxRegime: rfc ? input.taxRegime : null,
      legalName: rfc ? input.legalName.trim().slice(0, 120) || null : null,
    },
  });
  refresh();
  return { ok: true, message: "Perfil actualizado." };
}

export async function becomeSeller(acceptTerms: boolean): Promise<ProfileResult> {
  const user = await getCurrentUser();
  if (!acceptTerms) return { ok: false, message: "Debes aceptar los términos para vendedores." };
  if (user.role !== "BUYER") return { ok: true, message: "Tu cuenta ya puede vender." };
  if (!user.name) return { ok: false, message: "Completa tu nombre antes de activar ventas." };
  await db.user.update({ where: { id: user.id }, data: { role: "SELLER", sellerSince: new Date(), termsAcceptedAt: new Date() } });
  refresh();
  return { ok: true, message: "¡Cuenta de vendedor activada! Ya puedes publicar cartas." };
}

export async function addBankAccount(input: { clabe: string; accountHolder: string }): Promise<ProfileResult> {
  const user = await getCurrentUser();
  const check = validateClabe(input.clabe);
  if (!check.ok) return { ok: false, message: check.message };
  const holder = input.accountHolder.trim().slice(0, 120);
  if (holder.length < 3) return { ok: false, message: "Escribe el nombre del titular tal como aparece en el banco." };
  const count = await db.bankAccount.count({ where: { userId: user.id, deletedAt: null } });
  if (count >= 3) return { ok: false, message: "Puedes registrar hasta 3 cuentas." };
  await db.bankAccount.upsert({
    where: { userId_clabe: { userId: user.id, clabe: check.clabe } },
    create: { userId: user.id, clabe: check.clabe, bankName: check.bankName, accountHolder: holder, isDefault: count === 0 },
    update: { deletedAt: null, accountHolder: holder, bankName: check.bankName },
  });
  refresh();
  return { ok: true, message: `Cuenta ${check.bankName} ···${check.clabe.slice(-4)} registrada.` };
}

export async function removeBankAccount(bankAccountId: string): Promise<ProfileResult> {
  const user = await getCurrentUser();
  const updated = await db.bankAccount.updateMany({ where: { id: bankAccountId, userId: user.id, deletedAt: null }, data: { deletedAt: new Date(), isDefault: false } });
  refresh();
  return updated.count ? { ok: true, message: "Cuenta eliminada." } : { ok: false, message: "Cuenta no encontrada." };
}

export async function requestPayout(input: { bankAccountId: string; amountPesos: number }): Promise<ProfileResult> {
  const user = await getCurrentUser();
  const settings = await getSettings();
  const account = await db.bankAccount.findFirst({ where: { id: input.bankAccountId, userId: user.id, deletedAt: null } });
  if (!account) return { ok: false, message: "Selecciona una cuenta CLABE registrada." };
  const amountCents = Math.round(input.amountPesos * 100);
  if (!(amountCents >= settings.minPayoutCents)) return { ok: false, message: `El retiro mínimo es ${formatMXN(settings.minPayoutCents)}.` };
  const pending = await db.payoutRequest.count({ where: { userId: user.id, status: "REQUESTED" } });
  if (pending >= 3) return { ok: false, message: "Tienes 3 retiros en proceso. Espera a que se paguen." };

  try {
    await db.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({ where: { userId: user.id } });
      if (!wallet) throw new LedgerError("No tienes Wallet.");
      const request = await tx.payoutRequest.create({
        data: {
          userId: user.id,
          walletId: wallet.id,
          bankAccountId: account.id,
          amountCents,
          clabe: account.clabe,
          bankName: account.bankName,
          accountHolder: account.accountHolder,
        },
      });
      await postLedgerEntryForUser(tx, user.id, {
        amountCents: -amountCents,
        type: "PAYOUT_HOLD",
        description: `Retiro SPEI a ${account.bankName} ···${account.clabe.slice(-4)}`,
        payoutRequestId: request.id,
      });
    });
  } catch (error) {
    if (error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
  await notifications.notify([
    {
      userId: user.id,
      event: "PAYOUT_REQUESTED",
      title: "Solicitud de retiro recibida",
      body: `Enviaremos ${formatMXN(amountCents)} vía SPEI a ${account.bankName} ···${account.clabe.slice(-4)}.`,
      href: "/perfil",
    },
  ]);
  refresh();
  return { ok: true, message: `Retiro de ${formatMXN(amountCents)} solicitado.` };
}
