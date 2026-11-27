"use strict";

const MANUAL_FULFILMENT_ENABLED = () => process.env.VERCEL_ENV === "production" &&
  process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
  process.env.VERIFYFLOW_MANUAL_FULFILMENT_ENABLED === "true";
const MARGIN_MULTIPLIER = 1.20;

const SERVICES = [
  {
    id: "hosting_starter",
    name: "VerifyFlow Starter Hosting",
    category: "Web Hosting",
    description: "Shared hosting for one website with cPanel, WordPress, website builder and email.",
    supplierPriceCents: 699,
    retailPriceCents: 1200,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["20 GB storage", "1 website", "100 GB bandwidth", "2 CPU cores", "cPanel and WordPress", "Website builder and email"]
  },
  {
    id: "hosting_premium",
    name: "VerifyFlow Premium Hosting",
    category: "Web Hosting",
    description: "Shared hosting for freelancers and small businesses managing multiple websites.",
    supplierPriceCents: 1500,
    retailPriceCents: 1800,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["20 GB storage", "3 websites", "300 GB bandwidth", "4 CPU cores", "cPanel and WordPress", "Website builder and email"]
  },
  {
    id: "hosting_turbo",
    name: "VerifyFlow Turbo Hosting",
    category: "Web Hosting",
    description: "Higher-capacity shared hosting for busier websites and growing businesses.",
    supplierPriceCents: 2500,
    retailPriceCents: 3000,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["60 GB storage", "10 websites", "1,000 GB bandwidth", "6 CPU cores", "cPanel and WordPress", "Website builder, email and free SSL"]
  },
  {
    id: "ssl_positive",
    name: "VerifyFlow Positive SSL",
    category: "SSL Certificate",
    description: "Domain-validated SSL certificate for securing a single website.",
    supplierPriceCents: 959,
    retailPriceCents: 1151,
    billingPeriod: "annual",
    billingLabel: "per year",
    specifications: ["Domain validation", "24/7 certificate issuance", "Free site seal"]
  },
  {
    id: "ssl_essential",
    name: "VerifyFlow Essential SSL",
    category: "SSL Certificate",
    description: "SSL certificate with additional coverage and website scanning features.",
    supplierPriceCents: 1500,
    retailPriceCents: 1800,
    billingPeriod: "annual",
    billingLabel: "per year",
    specifications: ["Domain validation", "Unlimited server license", "PCI and daily website scanning", "Free site seal"]
  },
  {
    id: "ssl_extended_validation",
    name: "VerifyFlow Extended Validation SSL",
    category: "SSL Certificate",
    description: "Extended-validation SSL for organisations requiring identity checks. Certificate authority review can take up to 10 days.",
    supplierPriceCents: 9999,
    retailPriceCents: 11999,
    billingPeriod: "annual",
    billingLabel: "per year",
    specifications: ["Domain and organisation details", "Dynamic site seal", "Extended validation", "Certificate authority review may take up to 10 days"]
  }
];

function validateCatalog() {
  for (const service of SERVICES) {
    const marginPrice = Math.ceil(service.supplierPriceCents * MARGIN_MULTIPLIER - 1e-9);
    const expected = service.id === "hosting_starter" ? Math.max(1200, marginPrice) : marginPrice;
    if (expected !== service.retailPriceCents) {
      throw new Error("Manual service price does not match the configured retail margin: " + service.id);
    }
  }
}

function listManualServices() {
  validateCatalog();
  return SERVICES.map(service => ({
    id: service.id,
    name: service.name,
    category: service.category,
    description: service.description,
    specifications: [...service.specifications],
    priceCents: service.retailPriceCents,
    currency: "USD",
    billingPeriod: service.billingPeriod,
    billingLabel: service.billingLabel,
    productType: "manual_service",
    orderingEnabled: MANUAL_FULFILMENT_ENABLED()
  }));
}

function getManualService(id) {
  validateCatalog();
  const service = SERVICES.find(item => item.id === String(id || "").trim());
  if (!service) {
    const error = new Error("Choose a valid VerifyFlow hosting or SSL product.");
    error.code = "MANUAL_SERVICE_NOT_FOUND";
    error.status = 404;
    throw error;
  }
  return { ...service, orderingEnabled: MANUAL_FULFILMENT_ENABLED() };
}

function validateServiceDetails(value) {
  const details = String(value || "").trim().replace(/\r/g, "");
  if (details.length < 4 || details.length > 2000 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(details)) {
    const error = new Error("Enter the domain name and required setup details (4–2,000 characters).");
    error.code = "MANUAL_SERVICE_DETAILS_INVALID";
    error.status = 400;
    throw error;
  }
  return details;
}

module.exports = { listManualServices, getManualService, validateServiceDetails, MARGIN_MULTIPLIER };
