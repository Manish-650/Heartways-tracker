import { r2, type Num } from "./money";

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
  "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`;
}
function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", rest ? twoDigits(rest) : ""].filter(Boolean).join(" ");
}

/** Integer to words in the Indian system (Thousand, Lakh, Crore). */
export function integerToIndianWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${integerToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return parts.join(" ");
}

/** 91568 -> "Indian Rupees Ninety One Thousand Five Hundred Sixty Eight Only" */
export function amountInWords(v: Num): string {
  const amt = r2(v);
  const negative = amt.isNegative();
  const abs = amt.abs();
  const rupees = abs.floor().toNumber();
  const paise = abs.minus(abs.floor()).times(100).round().toNumber();
  let s = `Indian Rupees ${integerToIndianWords(rupees)}`;
  if (paise) s += ` and ${twoDigits(paise)} Paise`;
  return `${negative ? "Minus " : ""}${s} Only`;
}
