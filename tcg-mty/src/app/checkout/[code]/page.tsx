import { Suspense } from "react";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { PageSkeleton } from "@/components/ui";
import { CheckoutView } from "@/components/CheckoutView";

export default function CheckoutPage(props: PageProps<"/checkout/[code]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Checkout {...props} />
    </Suspense>
  );
}

async function Checkout({ params }: PageProps<"/checkout/[code]">) {
  const [{ code }, user] = await Promise.all([params, getCurrentUser()]);
  const checkout = await db.qrCheckout.findUnique({
    where: { code },
    include: { items: { include: { listing: { include: { catalog: true } } } }, seller: true, buyer: true },
  });
  if (!checkout) notFound();
  const expired = checkout.status === "OPEN" && checkout.expiresAt <= new Date();

  return (
    <CheckoutView
      code={checkout.code}
      status={expired ? "EXPIRED" : checkout.status}
      sellerName={checkout.seller.name ?? checkout.seller.handle ?? "Vendedor"}
      sellerHandle={checkout.seller.handle ?? ""}
      sellerColor={checkout.seller.avatarColor}
      buyerName={checkout.buyer?.name ?? null}
      isSeller={checkout.sellerId === user.id}
      currentUserName={user.name ?? user.email ?? "Tú"}
      balanceCents={user.wallet?.balanceCents ?? 0}
      totalCents={checkout.subtotalCents}
      expiresAt={checkout.expiresAt.toISOString()}
      items={checkout.items.map((i) => ({
        id: i.id,
        game: i.listing.catalog.game,
        cardName: i.listing.catalog.name,
        setName: i.listing.catalog.setName,
        setCode: i.listing.catalog.setCode,
        imageUrl: i.listing.catalog.imageUrl,
        condition: i.listing.condition,
        finish: i.listing.finish,
        language: i.listing.language,
        priceCents: i.priceCents,
      }))}
    />
  );
}
