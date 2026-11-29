"use strict";

const COUNTRY_CODES = new Set("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO GA GB GD GE GF GG GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" "));
const DISPLAY_NAMES = new Intl.DisplayNames(["en"], { type: "region" });
const COUNTRY_NAMES = new Map();

for (const code of COUNTRY_CODES) {
  const name = DISPLAY_NAMES.of(code);
  if (name && name !== code) COUNTRY_NAMES.set(name.toLowerCase(), name);
}

function normalizeCountryName(value) {
  const candidate = String(value || "").trim().replace(/\s+/g, " ");
  if (candidate.length < 2 || candidate.length > 80) return null;
  const upper = candidate.toUpperCase();
  if (COUNTRY_CODES.has(upper)) return DISPLAY_NAMES.of(upper);
  return COUNTRY_NAMES.get(candidate.toLowerCase()) || null;
}

module.exports = { normalizeCountryName, COUNTRY_CODES };
