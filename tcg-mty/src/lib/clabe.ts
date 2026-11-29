const WEIGHTS = [3, 7, 1];

export const BANK_CODES: Record<string, string> = {
  "002": "Banamex",
  "012": "BBVA México",
  "014": "Santander",
  "021": "HSBC",
  "030": "BanBajío",
  "036": "Inbursa",
  "044": "Scotiabank",
  "058": "Banregio",
  "072": "Banorte",
  "127": "Banco Azteca",
  "137": "BanCoppel",
  "638": "Nu México",
  "646": "STP",
  "999": "Banco Demo (pruebas)",
};

export function clabeCheckDigit(first17: string) {
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (Number(first17[i]) * WEIGHTS[i % 3]) % 10;
  return (10 - (sum % 10)) % 10;
}

export function validateClabe(raw: string): { ok: true; clabe: string; bankName: string } | { ok: false; message: string } {
  const clabe = raw.replace(/\s|-/g, "");
  if (!/^\d{18}$/.test(clabe)) return { ok: false, message: "La CLABE debe tener 18 dígitos." };
  const bankName = BANK_CODES[clabe.slice(0, 3)];
  if (!bankName) return { ok: false, message: `Código de banco ${clabe.slice(0, 3)} no reconocido.` };
  if (clabeCheckDigit(clabe.slice(0, 17)) !== Number(clabe[17])) return { ok: false, message: "Dígito verificador inválido. Revisa la CLABE." };
  return { ok: true, clabe, bankName };
}

export function maskClabe(clabe: string) {
  return `${clabe.slice(0, 3)} •••• •••• ${clabe.slice(-4)}`;
}
