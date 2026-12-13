import { ImageResponse } from "next/og";
import { publicBinder, publicProfileHeader } from "@/lib/public-profile";
import { BADGES, BADGE_ORDER, levelProgress, levelTitle } from "@/lib/xp-rules";
import { formatMXN } from "@/lib/config";

export const alt = "Carpeta pública en TCG MTY";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Downloads a remote image as a data URL so one slow/broken CDN image never breaks the whole card. */
async function inlineImage(url: string | null | undefined) {
  if (!url || !/^https:\/\//.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "image/jpeg";
    if (!type.startsWith("image/")) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength > 1_500_000) return null;
    return `data:${type};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const profile = await publicProfileHeader(handle);

  if (!profile) {
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#07080d", color: "#f5c451", fontSize: 64, fontWeight: 800 }}>
          TCG MTY
        </div>
      ),
      size,
    );
  }

  const cards = (await publicBinder(profile.id)).slice(0, 4);
  const [avatar, ...thumbs] = await Promise.all([inlineImage(profile.image), ...cards.map((c) => inlineImage(c.imageUrl))]);
  const progress = levelProgress(profile.xp);
  const badges = BADGE_ORDER.filter((b) => profile.badges.includes(b)).slice(0, 3);
  const floor = cards.length ? Math.min(...cards.map((c) => c.priceCents)) : 0;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "linear-gradient(135deg, #1a1408 0%, #07080d 45%, #120f24 100%)", color: "#fff", padding: 56, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 660, flexShrink: 0, paddingRight: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, color: "#f5c451", fontSize: 26, fontWeight: 800, letterSpacing: 2 }}>
            <div style={{ display: "flex", width: 44, height: 44, borderRadius: 12, background: "#f5c451", color: "#07080d", alignItems: "center", justifyContent: "center", fontSize: 16 }}>MTY</div>
            TCG MTY · CARPETA PÚBLICA
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 24, marginTop: 40 }}>
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatar} alt="" width={120} height={120} style={{ borderRadius: 28, objectFit: "cover" }} />
            ) : (
              <div style={{ display: "flex", width: 120, height: 120, borderRadius: 28, background: profile.avatarColor, color: "#07080d", alignItems: "center", justifyContent: "center", fontSize: 64, fontWeight: 900 }}>
                {profile.name[0]?.toUpperCase()}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 56, fontWeight: 800, lineHeight: 1.05 }}>{`@${profile.handle}`}</div>
              <div style={{ display: "flex", fontSize: 26, color: "rgba(255,255,255,0.65)", marginTop: 8 }}>
                {`Nivel ${profile.level} · ${levelTitle(profile.level)}`}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", width: 520, height: 14, borderRadius: 999, background: "rgba(255,255,255,0.1)", marginTop: 28, overflow: "hidden" }}>
            <div style={{ display: "flex", width: `${progress.pct}%`, height: "100%", background: "linear-gradient(90deg, #f5c451, #8b7cf6)" }} />
          </div>

          <div style={{ display: "flex", gap: 12, marginTop: 32, fontSize: 20 }}>
            <div style={{ display: "flex", flexDirection: "column", padding: "12px 18px", borderRadius: 18, background: "rgba(255,255,255,0.06)" }}>
              <span style={{ fontSize: 40, fontWeight: 800, color: "#f5c451" }}>{profile.cardsAvailable}</span>
              <span style={{ color: "rgba(255,255,255,0.6)" }}>cartas disponibles</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", padding: "12px 18px", borderRadius: 18, background: "rgba(255,255,255,0.06)" }}>
              <span style={{ fontSize: 40, fontWeight: 800 }}>{profile.completedDeals}</span>
              <span style={{ color: "rgba(255,255,255,0.6)" }}>tratos completados</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", padding: "12px 18px", borderRadius: 18, background: "rgba(255,255,255,0.06)" }}>
              <span style={{ fontSize: 40, fontWeight: 800, color: "#34d399" }}>{profile.reputation}</span>
              <span style={{ color: "rgba(255,255,255,0.6)" }}>reputación</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 12, marginTop: "auto", fontSize: 22, color: "rgba(255,255,255,0.75)" }}>
            {badges.map((b) => (
              <div key={b} style={{ display: "flex", padding: "8px 16px", borderRadius: 999, border: "2px solid rgba(245,196,81,0.5)", background: "rgba(245,196,81,0.12)" }}>
                {BADGES[b].label}
              </div>
            ))}
            {floor > 0 && <div style={{ display: "flex", padding: "8px 16px" }}>{`desde ${formatMXN(floor)} · Monterrey`}</div>}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", width: 420, gap: 14, alignContent: "center", justifyContent: "center" }}>
          {thumbs.filter(Boolean).length === 0 ? (
            <div style={{ display: "flex", width: 380, height: 520, borderRadius: 28, border: "3px dashed rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center", fontSize: 30, color: "rgba(255,255,255,0.5)" }}>
              Carpeta TCG
            </div>
          ) : (
            thumbs.map((src, i) =>
              src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={src} alt="" width={190} height={265} style={{ borderRadius: 12, objectFit: "cover", boxShadow: "0 12px 30px rgba(0,0,0,0.5)" }} />
              ) : null,
            )
          )}
        </div>
      </div>
    ),
    size,
  );
}
