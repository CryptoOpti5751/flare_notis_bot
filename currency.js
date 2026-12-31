const DEFAULT_CURRENCY = "usd";

/** Fiat codes supported for alert estimates (CoinGecko vs_currencies). */
const SUPPORTED_CURRENCIES = [
  "usd",
  "eur",
  "gbp",
  "jpy",
  "aud",
  "cad",
  "chf",
  "cny",
  "inr",
  "krw",
  "rub",
  "try",
  "brl",
  "mxn",
  "sek",
  "nzd",
  "sgd",
  "hkd",
  "nok",
  "pln",
];

const SYMBOL_BY_CURRENCY = {
  usd: "$",
  eur: "€",
  gbp: "£",
  jpy: "¥",
  aud: "A$",
  cad: "C$",
  chf: "CHF ",
  cny: "¥",
  inr: "₹",
  krw: "₩",
  rub: "₽",
  try: "₺",
  brl: "R$",
  mxn: "MX$",
  sek: "kr",
  nzd: "NZ$",
  sgd: "S$",
  hkd: "HK$",
  nok: "kr",
  pln: "zł",
};

function normalizeCurrency(code) {
  if (code == null || code === "") {
    return null;
  }
  const lower = String(code).trim().toLowerCase();
  if (!/^[a-z]{3}$/.test(lower)) {
    return null;
  }
  return SUPPORTED_CURRENCIES.includes(lower) ? lower : null;
}

function currencyLabel(code) {
  return String(code || DEFAULT_CURRENCY).toUpperCase();
}

/**
 * Format (~$1.23 USD) style estimate for alerts.
 * @param {string|number} tokenAmount
 * @param {number} unitPrice price per 1 token in the chosen currency
 * @param {string} currency normalized lowercase code
 */
function formatFiatEstimate(tokenAmount, unitPrice, currency = DEFAULT_CURRENCY) {
  if (!unitPrice || !Number.isFinite(unitPrice)) {
    return "";
  }
  const code = normalizeCurrency(currency) || DEFAULT_CURRENCY;
  const value = (parseFloat(String(tokenAmount)) * unitPrice).toFixed(2);
  const symbol = SYMBOL_BY_CURRENCY[code] || "";
  const amountText = symbol ? `${symbol}${value}` : value;
  return ` (~${amountText} ${currencyLabel(code)})`;
}

function listSupportedCurrenciesText() {
  return SUPPORTED_CURRENCIES.map((c) => c.toUpperCase()).join(", ");
}

module.exports = {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  normalizeCurrency,
  currencyLabel,
  formatFiatEstimate,
  listSupportedCurrenciesText,
};