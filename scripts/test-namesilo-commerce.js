"use strict";
const assert = require("node:assert/strict");
const { classifyTransferStatus, normalizeTransferStatus, validateRegistrationContact, registrationOutcome } = require("../lib/namesilo-commerce");

assert.equal(classifyTransferStatus("Transfer Completed"), "completed");
assert.equal(classifyTransferStatus(" Approved (Auto) "), "processing");
assert.equal(classifyTransferStatus("Pending at Registry"), "processing");
assert.equal(classifyTransferStatus("Pending Reply from Administrative Contact"), "processing");
assert.equal(classifyTransferStatus("Transfer Rejected"), "failed");
assert.equal(classifyTransferStatus("Incorrect Authorization Code"), "failed");
assert.equal(classifyTransferStatus(""), "unknown");
assert.equal(normalizeTransferStatus("  Pending   at Registry "), "pending at registry");

const contact = validateRegistrationContact({firstName:"Jane",lastName:"Doe",address:"1 Main Street",city:"Austin",state:"TX",postalCode:"78701",country:"US",email:"jane@example.com",phone:"+1.5125550199"});
assert.ok(contact);
assert.equal(validateRegistrationContact({...contact,firstName:"x".repeat(33)}),null);
assert.equal(validateRegistrationContact({...contact,address:"x".repeat(129)}),null);
assert.equal(validateRegistrationContact({...contact,country:"United States"}),null);\nassert.equal(validateRegistrationContact({...contact,state:"Texas"}),null);\nassert.equal(validateRegistrationContact({...contact,country:"CA",state:"ON"}).state,"ON");\nassert.equal(validateRegistrationContact({...contact,country:"CA",state:"Ontario"}),null);
assert.equal(validateRegistrationContact({...contact,phone:"+15125550199"}),null);
const normal=registrationOutcome({code:300,order_amount:"19.99"},1999);
assert.equal(normal.registered,true); assert.equal(normal.needsReview,false);
const nsFallback=registrationOutcome({code:301,order_amount:"19.99"},1999);
assert.equal(nsFallback.nameserverFallback,true); assert.equal(nsFallback.needsReview,false);
const contactFallback=registrationOutcome({code:302,order_amount:"19.99"},1999);
assert.equal(contactFallback.contactFallback,true); assert.equal(contactFallback.needsReview,true);
const variance=registrationOutcome({code:300,order_amount:"20.49"},1999);
assert.equal(variance.supplierPriceVarianceCents,50); assert.equal(variance.needsReview,true);
assert.equal(registrationOutcome({code:300},1999).needsReview,true);
console.log("NameSilo transfer, contact validation, registration fallback and supplier-price reconciliation tests passed.");
