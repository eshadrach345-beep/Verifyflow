"use strict";

const MANUAL_FULFILMENT_ENABLED = () => process.env.VERCEL_ENV === "production" &&
  process.env.VERIFYFLOW_LIVE_ORDERS_ENABLED === "true" &&
  process.env.VERIFYFLOW_MANUAL_FULFILMENT_ENABLED === "true";
const MARGIN_MULTIPLIER = 1.20;
const SERVER_MARGIN_MULTIPLIER = 2.00;

const LINUX_OS = [
  { id: "ubuntu-24.04-lts", label: "Ubuntu 24.04 LTS" },
  { id: "ubuntu-22.04-lts", label: "Ubuntu 22.04 LTS" },
  { id: "debian-13", label: "Debian 13" },
  { id: "almalinux-10", label: "AlmaLinux 10" },
  { id: "rocky-linux-10", label: "Rocky Linux 10" },
  { id: "centos-stream-10", label: "CentOS Stream 10" }
];
const WINDOWS_OS = [
  { id: "windows-server-2025", label: "Windows Server 2025 Standard" },
  { id: "windows-server-2022", label: "Windows Server 2022 Standard" }
];
const LINUX_SOFTWARE = [
  { id: "docker", label: "Docker & Docker Compose" },
  { id: "nginx", label: "Nginx" },
  { id: "apache", label: "Apache" },
  { id: "nodejs", label: "Node.js" },
  { id: "python", label: "Python 3" },
  { id: "php", label: "PHP" },
  { id: "mysql", label: "MySQL" },
  { id: "mariadb", label: "MariaDB" },
  { id: "postgresql", label: "PostgreSQL" },
  { id: "redis", label: "Redis" },
  { id: "wordpress", label: "WordPress" },
  { id: "git", label: "Git" },
  { id: "certbot", label: "Certbot (Let's Encrypt)" },
  { id: "wireguard", label: "WireGuard" },
  { id: "ufw", label: "UFW firewall" },
  { id: "fail2ban", label: "Fail2ban" }
];
const WINDOWS_SOFTWARE = [
  { id: "iis", label: "Internet Information Services (IIS)" },
  { id: "dotnet-hosting", label: ".NET Hosting Bundle" },
  { id: "sql-server-express", label: "SQL Server Express" },
  { id: "powershell-7", label: "PowerShell 7" },
  { id: "git", label: "Git for Windows" },
  { id: "nodejs", label: "Node.js" },
  { id: "python", label: "Python" },
  { id: "xampp", label: "XAMPP" },
  { id: "7zip", label: "7-Zip" }
];

const SERVICES = [
  {
    id: "hosting_starter",
    name: "VerifyFlow Starter Hosting",
    category: "Web Hosting",
    description: "Shared hosting for one website, with cPanel, WordPress, website builder and email.",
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
  },
  {
    id: "linux_vps_budget",
    name: "Budget Linux VPS · $8",
    category: "Linux VPS",
    serverFamily: "linux",
    description: "Entry-level Linux VPS for learning, small websites and lightweight development. The target configuration and location are confirmed before payment.",
    supplierPriceCents: 400,
    retailPriceCents: 800,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["1 vCPU core", "1 GB RAM", "25 GB SSD storage", "1 TB monthly transfer allowance", "Manual VerifyFlow provisioning", "Choose your Linux distribution and free software"],
    osChoices: LINUX_OS,
    softwareChoices: LINUX_SOFTWARE
  },
  {
    id: "linux_vps_s",
    name: "Linux VPS $20 · 2 vCPU / 4 GB RAM",
    category: "Linux VPS",
    serverFamily: "linux",
    description: "Affordable entry Linux VPS for small business sites, APIs, development and light production workloads.",
    supplierPriceCents: 1000,
    retailPriceCents: 2000,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["2 vCPU cores", "4 GB RAM", "80 GB SSD storage", "4 TB monthly transfer allowance", "Manual VerifyFlow provisioning", "Choose your Linux distribution and free software"],
    osChoices: LINUX_OS,
    softwareChoices: LINUX_SOFTWARE
  },
  {
    id: "linux_vps_m",
    name: "Linux VPS $35 · 4 vCPU / 8 GB RAM",
    category: "Linux VPS",
    serverFamily: "linux",
    description: "Balanced Linux VPS for business websites, databases, containers and multiple applications.",
    supplierPriceCents: 1750,
    retailPriceCents: 3500,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["4 vCPU cores", "8 GB RAM", "160 GB SSD storage", "8 TB monthly transfer allowance", "Manual VerifyFlow provisioning", "Choose your Linux distribution and free software"],
    osChoices: LINUX_OS,
    softwareChoices: LINUX_SOFTWARE
  },
  {
    id: "linux_vps_45",
    name: "Linux VPS $45 · 6 vCPU / 16 GB RAM",
    category: "Linux VPS",
    serverFamily: "linux",
    description: "Higher-memory Linux VPS for databases, containers, business applications and heavier workloads.",
    supplierPriceCents: 2250,
    retailPriceCents: 4500,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["6 vCPU cores", "16 GB RAM", "240 GB NVMe SSD storage", "12 TB monthly transfer allowance", "Manual VerifyFlow provisioning", "Choose your Linux distribution and free software"],
    osChoices: LINUX_OS,
    softwareChoices: LINUX_SOFTWARE
  },
  {
    id: "linux_vps_l",
    name: "Linux VPS $60 · 8 vCPU / 16 GB RAM",
    category: "Linux VPS",
    serverFamily: "linux",
    description: "High-throughput Linux VPS for busier applications, multiple services and larger workloads.",
    supplierPriceCents: 3000,
    retailPriceCents: 6000,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["8 vCPU cores", "16 GB RAM", "320 GB SSD storage", "16 TB monthly transfer allowance", "Manual VerifyFlow provisioning", "Choose your Linux distribution and free software"],
    osChoices: LINUX_OS,
    softwareChoices: LINUX_SOFTWARE
  },
  {
    id: "linux_vps_75",
    name: "Linux VPS $75 · 8 vCPU / 32 GB RAM",
    category: "Linux VPS",
    serverFamily: "linux",
    description: "High-memory Linux VPS for memory-intensive business workloads, databases and container stacks.",
    supplierPriceCents: 3750,
    retailPriceCents: 7500,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["8 vCPU cores", "32 GB RAM", "480 GB NVMe SSD storage", "20 TB monthly transfer allowance", "Manual VerifyFlow provisioning", "Choose your Linux distribution and free software"],
    osChoices: LINUX_OS,
    softwareChoices: LINUX_SOFTWARE
  },
  {
    id: "windows_rdp_budget",
    name: "Budget Windows RDP · $8",
    category: "Windows RDP",
    serverFamily: "windows",
    description: "Affordable entry-level Windows remote desktop for light browsing and basic remote tasks. Exact resources, location and licensed RDP availability are confirmed by VerifyFlow before payment.",
    supplierPriceCents: 400,
    retailPriceCents: 800,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["Budget entry-level configuration", "One remote desktop user", "CPU, RAM and storage confirmed with the selected location before payment", "Windows Server image and one valid RDP user licence must be confirmed before payment", "Manual VerifyFlow provisioning"],
    osChoices: WINDOWS_OS,
    softwareChoices: WINDOWS_SOFTWARE
  },
  {
    id: "windows_rdp_20",
    name: "Windows RDP $20 · 1 vCPU / 2 GB RAM",
    category: "Windows RDP",
    serverFamily: "windows",
    description: "Entry-level Windows remote desktop for one user, light browsing, office tasks and low-resource applications.",
    supplierPriceCents: 1000,
    retailPriceCents: 2000,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["1 vCPU core", "2 GB RAM", "45 GB SSD storage", "500 GB monthly transfer allowance", "One remote desktop user only", "Windows Server image and required RDP user licensing must be confirmed for the selected location before payment", "Manual VerifyFlow provisioning"],
    osChoices: WINDOWS_OS,
    softwareChoices: WINDOWS_SOFTWARE
  },
  {
    id: "windows_rdp_s",
    name: "Windows RDP $35 · 2 vCPU / 4 GB RAM",
    category: "Windows RDP",
    serverFamily: "windows",
    description: "Value Windows remote desktop for one user, everyday office tools, browser work and lightweight business applications.",
    supplierPriceCents: 1750,
    retailPriceCents: 3500,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["3 vCPU cores", "6 GB RAM", "100 GB NVMe SSD storage", "2 TB monthly transfer allowance", "One remote desktop user only", "Windows Server image and required RDP user licensing must be confirmed for the selected location before payment", "Manual VerifyFlow provisioning"],
    osChoices: WINDOWS_OS,
    softwareChoices: WINDOWS_SOFTWARE
  },
  {
    id: "windows_rdp_45",
    name: "Windows RDP $45 · 4 vCPU / 8 GB RAM",
    category: "Windows RDP",
    serverFamily: "windows",
    description: "Mid-range Windows remote desktop for one user, multi-tasking and heavier desktop applications.",
    supplierPriceCents: 2250,
    retailPriceCents: 4500,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["4 vCPU cores", "8 GB RAM", "160 GB NVMe SSD storage", "4 TB monthly transfer allowance", "One remote desktop user only", "Windows Server image and required RDP user licensing must be confirmed for the selected location before payment", "Manual VerifyFlow provisioning"],
    osChoices: WINDOWS_OS,
    softwareChoices: WINDOWS_SOFTWARE
  },
  {
    id: "windows_rdp_m",
    name: "Windows RDP $60 · 6 vCPU / 16 GB RAM",
    category: "Windows RDP",
    serverFamily: "windows",
    description: "High-memory Windows desktop for one user running more demanding office and business applications.",
    supplierPriceCents: 3000,
    retailPriceCents: 6000,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["6 vCPU cores", "16 GB RAM", "320 GB NVMe SSD storage", "5 TB monthly transfer allowance", "One remote desktop user only", "Windows Server image and required RDP user licensing must be confirmed for the selected location before payment", "Manual VerifyFlow provisioning"],
    osChoices: WINDOWS_OS,
    softwareChoices: WINDOWS_SOFTWARE
  },
  {
    id: "windows_rdp_l",
    name: "Windows RDP $75 · 8 vCPU / 32 GB RAM",
    category: "Windows RDP",
    serverFamily: "windows",
    description: "High-memory, high-compute Windows desktop for one user with demanding business workloads.",
    supplierPriceCents: 3750,
    retailPriceCents: 7500,
    billingPeriod: "monthly",
    billingLabel: "per month",
    specifications: ["8 vCPU cores", "32 GB RAM", "480 GB NVMe SSD storage", "10 TB monthly transfer allowance", "One remote desktop user only", "Windows Server image and required RDP user licensing must be confirmed for the selected location before payment", "Manual VerifyFlow provisioning"],
    osChoices: WINDOWS_OS,
    softwareChoices: WINDOWS_SOFTWARE
  }
];

function validateCatalog() {
  for (const service of SERVICES) {
    const isServer = Boolean(service.serverFamily);
    const multiplier = isServer ? SERVER_MARGIN_MULTIPLIER : MARGIN_MULTIPLIER;
    const marginPrice = Math.ceil(service.supplierPriceCents * multiplier - 1e-9);
    const expected = service.id === "hosting_starter" ? Math.max(1200, marginPrice) : marginPrice;
    if (expected !== service.retailPriceCents) {
      throw new Error("Manual service price does not match the configured retail margin: " + service.id);
    }
    if (isServer && (!Array.isArray(service.osChoices) || !service.osChoices.length ||
        !Array.isArray(service.softwareChoices) || !service.softwareChoices.length)) {
      throw new Error("Manual server service is missing supported OS or software choices: " + service.id);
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
    ...(service.serverFamily ? {
      serverFamily: service.serverFamily,
      osChoices: service.osChoices.map(choice => ({ ...choice })),
      softwareChoices: service.softwareChoices.map(choice => ({ ...choice }))
    } : {}),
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
    const error = new Error("Choose a valid VerifyFlow hosting, SSL, VPS or RDP product.");
    error.code = "MANUAL_SERVICE_NOT_FOUND";
    error.status = 404;
    throw error;
  }
  return { ...service, orderingEnabled: MANUAL_FULFILMENT_ENABLED() };
}

function validationError(message, code) {
  const error = new Error(message);
  error.code = code;
  error.status = 400;
  return error;
}

function validateManualServerOptions(service, value) {
  if (!service || !service.serverFamily || !Array.isArray(service.osChoices) || !Array.isArray(service.softwareChoices)) {
    throw validationError("Choose a valid VerifyFlow VPS or RDP plan.", "MANUAL_SERVER_PRODUCT_INVALID");
  }
  const options = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const osId = String(options.osId || "").trim();
  const os = service.osChoices.find(choice => choice.id === osId);
  if (!os) throw validationError("Choose a supported operating system for this server plan.", "MANUAL_SERVER_OS_INVALID");

  const requestedSoftware = Array.isArray(options.softwareIds) ? options.softwareIds : [];
  if (requestedSoftware.length > 8 || requestedSoftware.some(item => typeof item !== "string")) {
    throw validationError("Choose no more than eight supported applications.", "MANUAL_SERVER_SOFTWARE_INVALID");
  }
  const uniqueIds = [...new Set(requestedSoftware.map(item => item.trim()))];
  const softwareById = new Map(service.softwareChoices.map(choice => [choice.id, choice]));
  const software = uniqueIds.map(id => softwareById.get(id));
  if (software.some(item => !item)) {
    throw validationError("One or more selected applications are not available for this server plan.", "MANUAL_SERVER_SOFTWARE_INVALID");
  }
  const preferredRegion = String(options.preferredRegion || "").trim().replace(/[\u0000-\u001F\u007F]/g, "").slice(0, 80);
  const notes = String(options.notes || "").trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, 500);
  const selection = {
    serverFamily: service.serverFamily,
    osId: os.id,
    operatingSystem: os.label,
    software: software.map(item => ({ id: item.id, label: item.label })),
    preferredRegion,
    notes
  };
  const summary = [
    "Server type: " + service.category,
    "Operating system: " + os.label,
    "Software requested: " + (software.length ? software.map(item => item.label).join(", ") : "OS only"),
    "Preferred location: " + (preferredRegion || "No preference"),
    "Additional notes: " + (notes || "None")
  ].join("\n");
  return { selection, summary };
}

function validateServiceDetails(value) {
  const details = String(value || "").trim().replace(/\r/g, "");
  if (details.length < 4 || details.length > 2000 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(details)) {
    throw validationError("Enter the required domain or setup details (4–2,000 characters).", "MANUAL_SERVICE_DETAILS_INVALID");
  }
  return details;
}

module.exports = {
  listManualServices, getManualService, validateServiceDetails, validateManualServerOptions,
  MARGIN_MULTIPLIER, SERVER_MARGIN_MULTIPLIER
};
