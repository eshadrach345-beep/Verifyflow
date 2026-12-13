"use strict";
// One-click website templates: complete, working sites for common kinds of
// business, built instantly without AI credits. The copy is written to be true
// for any business of that kind (no invented reviews, numbers or awards), and
// store templates come with clearly marked sample products to replace.

const U = id => "https://images.unsplash.com/" + id + "?auto=format&fit=crop&w=1600&q=85";

const BRANDS = {
  store: { primary: "#111111", accent: "#ff6a3d", background: "#ffffff", text: "#151515", fontFamily: "Plus Jakarta Sans", preset: "bold", radius: "soft", heroStyle: "split" },
  restaurant: { primary: "#2b1a12", accent: "#e8a33d", background: "#fffaf3", text: "#22150f", fontFamily: "Fraunces", preset: "editorial", radius: "soft", heroStyle: "overlay" },
  logistics: { primary: "#0b2545", accent: "#f2a900", background: "#ffffff", text: "#0d1b2a", fontFamily: "Archivo", preset: "corporate", radius: "sharp", heroStyle: "overlay" },
  bank: { primary: "#062a4f", accent: "#16c79a", background: "#ffffff", text: "#0b1f33", fontFamily: "Plus Jakarta Sans", preset: "corporate", radius: "round", heroStyle: "split" },
  investment: { primary: "#0e0e10", accent: "#c9a45c", background: "#fbfaf7", text: "#141414", fontFamily: "Cormorant Garamond", preset: "luxe", radius: "sharp", heroStyle: "editorial" },
  realestate: { primary: "#1d2b28", accent: "#c8a165", background: "#fbfaf6", text: "#1b1f1e", fontFamily: "Playfair Display", preset: "luxe", radius: "soft", heroStyle: "overlay" },
  hotel: { primary: "#14302b", accent: "#d9b779", background: "#fcfbf8", text: "#1a1f1d", fontFamily: "Cormorant Garamond", preset: "luxe", radius: "soft", heroStyle: "overlay" },
  school: { primary: "#1b3a8a", accent: "#ffc93c", background: "#ffffff", text: "#13203f", fontFamily: "Outfit", preset: "fresh", radius: "round", heroStyle: "split" },
  clinic: { primary: "#0a5c6b", accent: "#58d1c9", background: "#ffffff", text: "#0f2a30", fontFamily: "Manrope", preset: "fresh", radius: "round", heroStyle: "split" },
  salon: { primary: "#3b1f2b", accent: "#f2b5c4", background: "#fffafb", text: "#2a1a21", fontFamily: "Playfair Display", preset: "editorial", radius: "round", heroStyle: "split" },
  church: { primary: "#2a1f4a", accent: "#f0c05a", background: "#ffffff", text: "#1c1630", fontFamily: "Lora", preset: "modern", radius: "soft", heroStyle: "overlay" },
  agency: { primary: "#0a0a0f", accent: "#7c5cff", background: "#ffffff", text: "#0f0f14", fontFamily: "Sora", preset: "tech", radius: "soft", heroStyle: "center" },
  events: { primary: "#3a1d3f", accent: "#f4c27a", background: "#fffaf6", text: "#231428", fontFamily: "Fraunces", preset: "editorial", radius: "soft", heroStyle: "overlay" },
  construction: { primary: "#1f2326", accent: "#ffb400", background: "#ffffff", text: "#16191b", fontFamily: "Archivo", preset: "bold", radius: "sharp", heroStyle: "overlay" },
  law: { primary: "#1a2238", accent: "#b08d57", background: "#ffffff", text: "#151b2c", fontFamily: "Lora", preset: "corporate", radius: "sharp", heroStyle: "split" },
  fitness: { primary: "#0d0d0d", accent: "#c6ff00", background: "#ffffff", text: "#0d0d0d", fontFamily: "Archivo", preset: "bold", radius: "sharp", heroStyle: "overlay" }
};
const KINDS = Object.keys(BRANDS);
const LABELS = {
  store: "Online store", restaurant: "Restaurant & food", logistics: "Shipping & logistics", bank: "Bank & microfinance", investment: "Investment & finance",
  realestate: "Real estate", hotel: "Hotel & shortlet", school: "School & training", clinic: "Clinic & health", salon: "Salon & beauty",
  church: "Church & ministry", agency: "Agency & tech", events: "Events & weddings", construction: "Construction & building", law: "Law firm", fitness: "Gym & fitness"
};

const item = (title, body, icon, extra = {}) => ({ title, body, icon, ...extra });
const hero = (eyebrow, heading, body, button, buttonUrl, second, secondUrl, image, layout) => ({ id: "hero", type: "hero", layout: layout || "", eyebrow, heading, body, buttonLabel: button, buttonUrl, secondaryButtonLabel: second || "", secondaryButtonUrl: secondUrl || "", imageUrl: image ? U(image) : "" });
const cta = (heading, body, button, url) => ({ id: "cta", type: "cta", eyebrow: "Get started", heading, body, buttonLabel: button, buttonUrl: url });
const form = (id, formKind, eyebrow, heading, body, button) => ({ id, type: "form", formKind, eyebrow, heading, body, buttonLabel: button });
const contactPage = (name, intro) => ({ slug: "contact", title: "Contact", description: "Get in touch with " + name + ".", sections: [
  { id: "contact", type: "contact", eyebrow: "Contact", heading: "Talk to " + name, body: intro },
  form("contact-form", "contact", "Send a message", "We'll reply as soon as we can", "Tell us what you need and how to reach you.", "Send message")
] });

function samples(kind, currency) {
  const naira = currency === "NGN";
  const p = (name, category, price, description, extra = {}) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, category, price: Math.round((naira ? price * 1500 : price) * 100), description, sample: true, ...extra });
  if (kind === "restaurant") return [
    p("Smoky Party Jollof", "Mains", 8, "Long-grain rice cooked low and slow in a rich tomato and pepper base.", { featured: true, images: [U("photo-1414235077428-338989a2e8c0")] }),
    p("Grilled Chicken Platter", "Mains", 12, "Spiced, flame-grilled chicken with your choice of side.", { featured: true, options: [{ name: "Side", values: ["Jollof", "Fried rice", "Plantain"] }], images: [U("photo-1517248135467-4c7edcad34c4")] }),
    p("Small Chops Box", "Sides", 10, "Puff-puff, samosa, spring rolls and peppered gizzard.", { featured: true, images: [U("photo-1555396273-367ea4eb4db5")] }),
    p("Fresh Juice", "Drinks", 3, "Pressed daily.", { options: [{ name: "Flavour", values: ["Pineapple", "Orange", "Watermelon"] }], images: [U("photo-1495474472287-4d71bcdd2085")] })
  ];
  return [
    p("Everyday Sneakers", "Shoes", 45, "Light, cushioned sneakers made for all-day comfort.", { featured: true, badge: "New", options: [{ name: "Size", values: ["40", "41", "42", "43", "44"] }], images: [U("photo-1441986300917-64674bd600d8")] }),
    p("Classic Tote Bag", "Bags", 30, "Roomy, structured tote with an inside zip pocket.", { featured: true, images: [U("photo-1483985988355-763728e1935b")] }),
    p("Linen Shirt", "Clothing", 28, "Breathable linen for warm days.", { featured: true, options: [{ name: "Size", values: ["S", "M", "L", "XL"] }, { name: "Colour", values: ["White", "Sand", "Navy"] }], images: [U("photo-1490481651871-ab68de25d43d")] }),
    p("Wireless Headphones", "Electronics", 60, "Clear sound with long battery life.", { featured: true, badge: "Bestseller", images: [U("photo-1505740420928-5e560c06d30e")] }),
    p("Everyday Watch", "Accessories", 50, "Minimal watch with a leather strap.", { compareAt: Math.round((naira ? 65 * 1500 : 65) * 100), badge: "Sale", images: [U("photo-1529139574466-a303027c1d8b")] }),
    p("Laptop Essentials Kit", "Electronics", 35, "Stand, sleeve and cable organiser.", { images: [U("photo-1498049794561-7780e7231661")] }),
    p("Summer Dress", "Clothing", 40, "Flowing dress in soft, easy-care fabric.", { options: [{ name: "Size", values: ["S", "M", "L"] }], images: [U("photo-1490481651871-ab68de25d43d")] }),
    p("Leather Belt", "Accessories", 18, "Full-grain leather that ages beautifully.", { images: [U("photo-1483985988355-763728e1935b")] })
  ];
}

function pagesFor(kind, name, d) {
  const about = (heading, body, image, bullets) => ({ id: "about", type: "about", layout: "split", eyebrow: "About us", heading, body, imageUrl: image ? U(image) : "", items: bullets || [] });
  switch (kind) {
    case "store": return [
      { slug: "home", title: "Home", sections: [
        hero("New collection", "Shop the pieces everyone is asking about", d || "Quality products, fair prices and fast delivery — ordered in a few taps.", "Shop now", "/shop", "Browse categories", "#categories", "photo-1441986300917-64674bd600d8"),
        { id: "categories", type: "categories", eyebrow: "Browse", heading: "Shop by category", body: "Find exactly what you're looking for." },
        { id: "best-sellers", type: "featured", eyebrow: "Best sellers", heading: "Customer favourites", body: "Our most-loved products, ready to ship.", buttonLabel: "View all products", buttonUrl: "/shop" },
        { id: "why-us", type: "features", layout: "cards", eyebrow: "Why shop with us", heading: "Easy from cart to doorstep", body: "", items: [item("Fast delivery", "We pack and dispatch your order quickly.", "truck"), item("Pay your way", "Pay on delivery, by bank transfer or online.", "card"), item("Real support", "Questions before or after you buy? Just message us.", "chat")] },
        { id: "newsletter", type: "form", formKind: "newsletter", eyebrow: "Stay in the loop", heading: "Be first to hear about new arrivals", body: "Join our list for new products and offers.", buttonLabel: "Subscribe" }
      ] },
      { slug: "shop", title: "Shop", sections: [{ id: "shop", type: "shop", eyebrow: "Shop", heading: "All products", body: "Search, filter and order in a few taps." }] },
      { slug: "faq", title: "FAQ", sections: [{ id: "faq", type: "faq", eyebrow: "Help", heading: "Questions about ordering", body: "", items: [item("How do I place an order?", "Add products to your cart and check out, or order on WhatsApp — whichever is easier for you."), item("How can I pay?", "Choose a payment option at checkout. You'll see the details straight after placing your order."), item("How long does delivery take?", "We'll confirm your delivery time when we contact you about your order."), item("Can I return an item?", "Contact us as soon as possible and we'll help you with your order.")] }] },
      contactPage(name, "Questions about a product or an order? We're happy to help.")
    ];
    case "restaurant": return [
      { slug: "home", title: "Home", sections: [
        hero("Welcome", "Food made with heart, served with pride", d || "Fresh ingredients, bold flavours and a warm welcome every time.", "Order now", "/order", "Book a table", "#reserve", "photo-1517248135467-4c7edcad34c4", "overlay"),
        about("Our kitchen", "Every dish starts with good ingredients and careful cooking.", "photo-1414235077428-338989a2e8c0"),
        { id: "favourites", type: "featured", eyebrow: "Favourites", heading: "Order our most-loved dishes", body: "Freshly prepared and ready for pickup or delivery.", buttonLabel: "See the full menu", buttonUrl: "/order" },
        form("reserve", "reservation", "Reservations", "Book a table", "Tell us when you're coming and how many guests — we'll confirm by phone.", "Request a table"),
        cta("Hungry already?", "Order online in a few taps.", "Order now", "/order")
      ] },
      { slug: "order", title: "Order", sections: [{ id: "order", type: "shop", eyebrow: "Order online", heading: "Our menu", body: "Choose your dishes and order for pickup or delivery." }] },
      contactPage(name, "Call, message or visit us — we'd love to feed you.")
    ];
    case "logistics": return [
      { slug: "home", title: "Home", sections: [
        hero("Shipping & logistics", "Your cargo, delivered with care and on time", d || "Air, sea and road freight with clear updates from pickup to delivery.", "Get a quote", "#quote", "Track a shipment", "/track", "photo-1494412519320-aa613dfb7738", "overlay"),
        { id: "tracking", type: "tracking", eyebrow: "Track", heading: "Where is my shipment?", body: "Enter your tracking number to see the latest update." },
        { id: "services", type: "services", layout: "cards", eyebrow: "What we do", heading: "Freight solutions for every load", body: "", items: [item("Air freight", "Fast international shipping for urgent and high-value goods.", "plane"), item("Sea freight", "Cost-effective container shipping for larger loads.", "ship"), item("Road haulage", "Reliable trucking between cities and across borders.", "truck"), item("Warehousing", "Safe storage and handling until you need your goods.", "box")] },
        { id: "process", type: "process", layout: "steps", eyebrow: "How it works", heading: "Shipping made simple", body: "", items: [item("Request a quote", "Tell us what you're sending and where."), item("We collect", "We pick up or receive your goods and log them."), item("Track it", "Follow every step with your tracking number."), item("Delivered", "Your goods arrive and we confirm delivery.")] },
        form("quote", "quote", "Quote", "Request a shipping quote", "Share the details of your shipment and we'll send you a price.", "Get my quote")
      ] },
      { slug: "track", title: "Track", sections: [{ id: "track", type: "tracking", eyebrow: "Shipment tracking", heading: "Track your shipment", body: "Enter the tracking number on your receipt." }] },
      { slug: "services", title: "Services", sections: [
        { id: "all-services", type: "services", layout: "cards", eyebrow: "Services", heading: "Everything you need to move goods", body: "", items: [item("Import & export", "We help you move goods in and out of the country.", "globe"), item("Door-to-door delivery", "From pickup to the final address.", "home"), item("Business logistics", "Regular shipping for companies and online stores.", "briefcase")] },
        cta("Ready to ship?", "Tell us what you're sending.", "Get a quote", "/#quote")
      ] },
      contactPage(name, "Talk to our team about your next shipment.")
    ];
    case "bank": return [
      { slug: "home", title: "Home", sections: [
        hero("Banking made simple", "Save, borrow and grow with a bank that knows you", d || "Accounts, savings and loans designed around your goals, with friendly people to help.", "Start an application", "#apply", "Loan calculator", "#calculator", "photo-1486406146926-c627a92ad1ab"),
        { id: "services", type: "services", layout: "cards", eyebrow: "What we offer", heading: "Financial services for people and businesses", body: "", items: [item("Savings accounts", "Build a habit of saving with an account that works for you.", "wallet"), item("Personal loans", "Funds for life's plans, with repayments you can manage.", "bank"), item("Business banking", "Accounts and credit to help your business grow.", "briefcase"), item("Fixed deposits", "Put money aside for a fixed period.", "lock")] },
        { id: "calculator", type: "calculator", calcKind: "loan", eyebrow: "Plan ahead", heading: "Estimate your loan repayments", body: "Results are estimates only and not an offer of credit." },
        { id: "security", type: "features", layout: "cards", eyebrow: "Your security", heading: "Your money and data, protected", body: "", items: [item("We never ask for your PIN", "Our staff will never ask for your PIN, password or one-time code.", "shield"), item("Clear terms", "We explain fees and terms before you sign anything.", "check"), item("Real people", "Talk to our team whenever you have a question.", "chat")] },
        { id: "faq", type: "faq", eyebrow: "FAQ", heading: "Common questions", body: "", items: [item("How do I open an account?", "Send us a request with the form below and our team will contact you with the next steps."), item("Will you ever ask for my PIN or password?", "No. We will never ask for your PIN, password or one-time code by phone, email or message."), item("How long does a loan decision take?", "It depends on the loan. Our team will explain the timeline when they contact you.")] },
        form("apply", "application", "Get started", "Request a call back", "Leave your details and our team will contact you about opening an account or applying for a loan. Never share your PIN or password.", "Request a call back")
      ] },
      { slug: "loans", title: "Loans", sections: [
        { id: "loans", type: "services", layout: "cards", eyebrow: "Loans", heading: "Loans for life and business", body: "", items: [item("Salary loans", "For salary earners who need funds quickly.", "wallet"), item("SME loans", "Working capital to grow your business.", "briefcase"), item("Asset finance", "Spread the cost of equipment or vehicles.", "car")] },
        { id: "loan-calculator", type: "calculator", calcKind: "loan", eyebrow: "Calculator", heading: "See what repayments could look like", body: "Estimates only. Your actual rate and repayments are confirmed after assessment." },
        form("loan-apply", "application", "Apply", "Start a loan enquiry", "Tell us what you need and we'll contact you.", "Send enquiry")
      ] },
      contactPage(name, "Visit a branch or contact our team.")
    ];
    case "investment": return [
      { slug: "home", title: "Home", sections: [
        hero("Wealth & investment", "Thoughtful investing for the long term", d || "Clear advice and disciplined portfolios built around your goals and comfort with risk.", "Book a consultation", "#consult", "Our approach", "#approach", "photo-1460925895917-afdab827c52f", "editorial"),
        { id: "approach", type: "about", layout: "split", eyebrow: "Our approach", heading: "Planning first, products second", body: "We start by understanding your goals, timeline and comfort with risk, then recommend a plan that fits.", imageUrl: U("photo-1454165804606-c3d57bc86b40") },
        { id: "services", type: "services", layout: "cards", eyebrow: "Services", heading: "How we help", body: "", items: [item("Portfolio management", "Diversified portfolios managed with discipline.", "chart"), item("Retirement planning", "A clear plan for the life you want later.", "target"), item("Financial advice", "Straight answers to your money questions.", "chat")] },
        { id: "calculator", type: "calculator", calcKind: "investment", eyebrow: "Illustration", heading: "See how regular investing can add up", body: "This is an illustration only. Investments can go down as well as up and returns are not guaranteed." },
        { id: "faq", type: "faq", eyebrow: "FAQ", heading: "Good questions to ask", body: "", items: [item("Are returns guaranteed?", "No. All investments carry risk, and the value of your investment can go down as well as up."), item("What does it cost?", "We explain all fees clearly before you invest."), item("How do I start?", "Book a consultation and we'll talk through your goals.")] },
        form("consult", "booking", "Consultation", "Book a consultation", "Choose a time that suits you and we'll be in touch to confirm.", "Request consultation")
      ] },
      contactPage(name, "Speak with our team about your goals.")
    ];
    default: return genericPages(kind, name, d);
  }
}

// Shared structure for service businesses, with kind-specific words and photos.
const SERVICE_KINDS = {
  realestate: { eyebrow: "Real estate", heading: "Find a place you'll love to call home", image: "photo-1600607687939-ce8a6c25118c", services: [["Property sales", "Homes and land for sale.", "home"], ["Rentals & shortlets", "Comfortable places to stay.", "key"], ["Property management", "We look after your property for you.", "building"]], formKind: "booking", formHeading: "Book an inspection", button: "Book an inspection" },
  hotel: { eyebrow: "Stay with us", heading: "Rest, relax and feel at home", image: "photo-1566073771259-6a8506099945", services: [["Comfortable rooms", "Clean, calm rooms for a good night's sleep.", "home"], ["Dining", "Good food without leaving the building.", "utensils"], ["Events & meetings", "Spaces for gatherings and work.", "users"]], formKind: "reservation", formHeading: "Reserve your stay", button: "Check availability" },
  school: { eyebrow: "Admissions open", heading: "Where curious minds grow", image: "photo-1503676260728-1c00da094a0b", services: [["Programmes", "Learning paths for every stage.", "book"], ["Qualified teachers", "Caring educators who know their subjects.", "graduation"], ["Safe environment", "A secure, supportive place to learn.", "shield"]], formKind: "application", formHeading: "Apply or ask about admission", button: "Send application" },
  clinic: { eyebrow: "Caring for you", heading: "Health care that puts you first", image: "photo-1519494026892-80bbd2d6fd0d", services: [["Consultations", "Speak with a clinician about your health.", "cross"], ["Tests & diagnostics", "Get answers quickly.", "check"], ["Follow-up care", "Support after your visit.", "heart"]], formKind: "booking", formHeading: "Book an appointment", button: "Request appointment" },
  salon: { eyebrow: "Beauty & care", heading: "Look good. Feel even better.", image: "photo-1560066984-138dadb4c035", services: [["Hair", "Cuts, styling, braids and treatments.", "scissors"], ["Nails", "Manicures and pedicures.", "sparkle"], ["Skin & makeup", "Facials and makeup for every occasion.", "heart"]], formKind: "booking", formHeading: "Book your appointment", button: "Book now" },
  church: { eyebrow: "Welcome home", heading: "A family of faith, open to everyone", image: "photo-1478147427282-58a87a120781", services: [["Sunday service", "Worship with us every week.", "calendar"], ["Fellowship", "Groups where you belong.", "users"], ["Outreach", "Serving our community together.", "heart"]], formKind: "contact", formHeading: "Prayer requests & enquiries", button: "Send" },
  agency: { eyebrow: "Digital agency", heading: "We build brands and products people love", image: "photo-1519389950473-47ba0277781c", services: [["Brand & design", "Identity, websites and campaigns.", "sparkle"], ["Software", "Apps and platforms that scale.", "bolt"], ["Growth", "Marketing that brings results.", "chart"]], formKind: "quote", formHeading: "Tell us about your project", button: "Get a proposal" },
  events: { eyebrow: "Events & weddings", heading: "Celebrations people talk about for years", image: "photo-1519225421980-715cb0215aed", services: [["Planning", "From first idea to final toast.", "calendar"], ["Decor", "Beautiful spaces with your style.", "sparkle"], ["Coordination", "We run the day so you can enjoy it.", "users"]], formKind: "booking", formHeading: "Check if your date is free", button: "Check my date" },
  construction: { eyebrow: "Construction", heading: "Built right. Built to last.", image: "photo-1587582423116-ec07293f0395", services: [["Building", "Homes and commercial buildings.", "building"], ["Renovation", "Upgrades and repairs done properly.", "tool"], ["Project management", "On time, on budget, clearly reported.", "check"]], formKind: "quote", formHeading: "Request a quote", button: "Get a quote" },
  law: { eyebrow: "Legal services", heading: "Clear legal advice when it matters", image: "photo-1589829545856-d10d557cf95f", services: [["Corporate law", "Company formation, contracts and compliance.", "briefcase"], ["Property law", "Transactions and disputes.", "home"], ["Litigation", "Representation when you need it.", "shield"]], formKind: "booking", formHeading: "Book a consultation", button: "Request consultation" },
  fitness: { eyebrow: "Train with us", heading: "Stronger every single week", image: "photo-1534438327276-14e5300c3a48", services: [["Personal training", "One-on-one coaching.", "target"], ["Group classes", "Energy that keeps you coming back.", "users"], ["Nutrition", "Guidance that supports your training.", "leaf"]], formKind: "booking", formHeading: "Book a free session", button: "Book a session" }
};
function genericPages(kind, name, d) {
  const k = SERVICE_KINDS[kind] || SERVICE_KINDS.agency;
  return [
    { slug: "home", title: "Home", sections: [
      hero(k.eyebrow, k.heading, d || name + " — professional service, friendly people and results you can see.", k.button, "#book", "Our services", "/services", k.image, "overlay"),
      { id: "services", type: "services", layout: "cards", eyebrow: "What we do", heading: "Our services", body: "", items: k.services.map(([t, b, i]) => item(t, b, i)) },
      { id: "about", type: "about", layout: "split", eyebrow: "About us", heading: "Why people choose " + name, body: d || "We take time to understand what you need and deliver it with care." },
      { id: "process", type: "process", layout: "steps", eyebrow: "How it works", heading: "Simple from start to finish", body: "", items: [item("Get in touch", "Tell us what you need."), item("We plan it", "We agree the details with you."), item("We deliver", "We get it done, properly.")] },
      form("book", k.formKind, "Get started", k.formHeading, "Fill in the form and we'll get back to you shortly.", k.button)
    ] },
    { slug: "services", title: "Services", sections: [
      { id: "all-services", type: "services", layout: "cards", eyebrow: "Services", heading: "How we can help", body: "", items: k.services.map(([t, b, i]) => item(t, b, i)) },
      cta("Ready when you are", "Reach out and we'll take it from there.", k.button, "/#book")
    ] },
    contactPage(name, "We'd love to hear from you.")
  ];
}

function buildTemplate(kind, { name, description, contact, currency } = {}) {
  const k = KINDS.includes(kind) ? kind : "agency";
  const b = BRANDS[k];
  const siteName = String(name || "My business").slice(0, 100);
  const brief = String(description || "").trim();
  const d = brief.length >= 30 && brief.length <= 240 ? brief : "";
  const cur = String(currency || "").toUpperCase() || (contact && /^\+?234/.test(String(contact.phone || contact.whatsapp || "").replace(/\s/g, "")) ? "NGN" : "NGN");
  const hasStore = k === "store" || k === "restaurant";
  const site = {
    kind: k, siteName, tagline: d ? d.split(/[.!?]/)[0].slice(0, 120) : LABELS[k],
    brand: { primary: b.primary, accent: b.accent, background: b.background, text: b.text, fontFamily: b.fontFamily },
    theme: { preset: b.preset, radius: b.radius, heroStyle: b.heroStyle },
    seo: { title: siteName + " — " + LABELS[k], description: (d || siteName + ": " + LABELS[k].toLowerCase() + ".").slice(0, 170) },
    contact: contact || {},
    pages: pagesFor(k, siteName, d)
  };
  if (hasStore) site.store = { currency: cur, products: samples(k, cur), ordering: { cart: true, whatsapp: Boolean(contact && contact.whatsapp), whatsappNumber: (contact && contact.whatsapp) || "" }, checkout: { payOnDelivery: true } };
  return site;
}

module.exports = { KINDS, LABELS, BRANDS, buildTemplate };
