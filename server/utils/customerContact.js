// Phone numbers and the stand-in email for customers signed up at the till.

// Nigerian mobile numbers in one form, "2348031112233", so 0803 111 2233,
// +234 803 111 2233 and 803 111 2233 are the same customer. Null if it
// isn't a Nigerian mobile number.
export function normalizeNgPhone(input) {
  const d = String(input || "").replace(/\D/g, "");
  if (/^0[789]\d{9}$/.test(d)) return `234${d.slice(1)}`;
  if (/^234[789]\d{9}$/.test(d)) return d;
  if (/^[789]\d{9}$/.test(d)) return `234${d}`;
  return null;
}

// Digits to look for in saved phones ("2348031112233") from what staff
// type, whole or partial: "0803 111", "+234 803 111" and "803111" all give
// "803111". Null if fewer than 4 digits.
export function phoneSearchDigits(q) {
  let d = String(q || "").replace(/\D/g, "");
  if (d.startsWith("234")) d = d.slice(3);
  else if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 4 ? d : null;
}

// "2348031112233" → "0803 111 2233"
export const displayNgPhone = (n) => (n && /^234\d{10}$/.test(n) ? `0${n.slice(3, 6)} ${n.slice(6, 9)} ${n.slice(9)}` : n || null);

// Accounts need an email, but a walk-in customer may not give one. They get
// an address on the reserved .invalid domain, which can never receive mail;
// sendEmail skips it. Giving a real email later replaces it.
export const placeholderEmail = (phone) => `till-${phone}@no-email.invalid`;
export const isPlaceholderEmail = (email) => /@no-email\.invalid$/i.test(String(email || ""));

// What staff and the admin see: no stand-in address.
export const shownEmail = (email) => (isPlaceholderEmail(email) ? null : email);
