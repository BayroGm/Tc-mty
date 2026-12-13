const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function randomCode(length = 6) {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return out;
}

export function randomPin() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function orderCode() {
  return `TCG-${randomCode(5)}`;
}

export function depositCode() {
  return `DEP-${randomCode(6)}`;
}

export function pickupCode() {
  return `RET-${randomCode(6)}`;
}

export function bountyCode() {
  return `SEB-${randomCode(5)}`;
}

export function bountyDepositCode() {
  return `BDP-${randomCode(6)}`;
}

export function bountyPickupCode() {
  return `BRT-${randomCode(6)}`;
}

export function tradeCode() {
  return `TRD-${randomCode(5)}`;
}

export function tradeDepositCode() {
  return `TDP-${randomCode(6)}`;
}

export function tradePickupCode() {
  return `TRT-${randomCode(6)}`;
}

export type CounterCodeKind = "ORDER" | "BOUNTY" | "TRADE";

/** Routes a scanned/typed code to the counter tab that handles it. */
export function counterCodeKind(code: string): CounterCodeKind {
  if (/^(SEB|BDP|BRT)-/.test(code)) return "BOUNTY";
  if (/^(TRD|TDP|TRT)-/.test(code)) return "TRADE";
  return "ORDER";
}

export function binderCode() {
  return `MESA-${randomCode(5)}`;
}

export function qrPayload(kind: "DEPOSIT" | "PICKUP", code: string) {
  return `TCGMTY:${kind}:${code}`;
}

export function parseScannedCode(raw: string) {
  const value = raw.trim().toUpperCase();
  const match = value.match(/^TCGMTY:(DEPOSIT|PICKUP):(.+)$/);
  if (match) return match[2];
  return value;
}
