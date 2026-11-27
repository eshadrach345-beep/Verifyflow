"use strict";
const assert=require("node:assert/strict");
const {classifySmmService,describeSmmServiceName}=require("../lib/smm-categorizer");
const cases=[
 [{category:"Instagram",name:"Instagram Followers",description:"Real followers"},"Instagram","Followers","high"],
 [{category:"Instagram",name:"Premium Likes",description:"Instagram post likes"},"Instagram","Likes","high"],
 [{category:"TikTok",name:"Video Views"},"TikTok","Views","high"],
 [{name:"YouTube Subscribers",description:"Channel growth"},"YouTube","Subscribers","high"],
 [{name:"Telegram Group Members"},"Telegram","Members","high"],
 [{name:"Instagram Story Views"},"Instagram","Story Views","high"],
 [{name:"Mystery digital service",description:"No platform or action specified"},"Other","Other","needs_review"]
];
for(const [input,platform,subcategory,status] of cases){const result=classifySmmService(input);assert.equal(result.platform,platform);assert.equal(result.subcategory,subcategory);assert.equal(result.classificationStatus,status);}
const described=describeSmmServiceName("Instagram Views [Max: 60K] [Start Time: 0-1 Hour] [Speed: 60K/Day]","","Instagram");
assert.equal(described.displayName,"Views");assert.equal(described.summary,"Instagram Views");assert.match(described.fullDescription,/Max: 60K.*Speed: 60K\/Day/);
const withDescription=describeSmmServiceName("TikTok Likes [Max: 10K]","Likes on your TikTok posts","TikTok");
assert.equal(withDescription.summary,"Likes on your TikTok posts");assert.match(withDescription.fullDescription,/TikTok Likes \[Max: 10K\]/);
console.log("SMM classification and full service description tests passed.");
