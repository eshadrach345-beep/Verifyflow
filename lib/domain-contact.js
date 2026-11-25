"use strict";

const US_STATE_CODES = new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC AS GU MP PR VI".split(" "));
const CA_PROVINCE_CODES = new Set("AB BC MB NB NL NS NT NU ON PE QC SK YT".split(" "));

function validateRegistrationContact(input = {}) {
  const clean = value => String(value || "").trim().replace(/\s+/g, " ");
  const contact = {
    firstName: clean(input.firstName), lastName: clean(input.lastName),
    address: clean(input.address), city: clean(input.city), state: clean(input.state),
    postalCode: clean(input.postalCode), country: clean(input.country).toUpperCase(),
    email: clean(input.email).toLowerCase(), phone: clean(input.phone)
  };
  const limits = { firstName: 32, lastName: 32, address: 128, city: 64, state: 64, postalCode: 16, country: 3, email: 128, phone: 32 };
  if (Object.entries(limits).some(([key, max]) => !contact[key] || contact[key].length > max)) return null;
  if (!/^[A-Z]{2,3}$/.test(contact.country)) return null;
  if (contact.country === "US" && !US_STATE_CODES.has(contact.state.toUpperCase())) return null;
  if (contact.country === "CA" && !CA_PROVINCE_CODES.has(contact.state.toUpperCase())) return null;
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(contact.email)) return null;
  if (!/^\\+[1-9]\\d{0,2}\\.\\d{4,14}$/.test(contact.phone)) return null;
  return contact;
}

module.exports = { validateRegistrationContact };
