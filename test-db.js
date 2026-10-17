const fs = require('fs');
const env = fs.readFileSync('.env.local', 'utf8');
const envVars = {};
env.split('\n').forEach(line => {
  const [key, ...val] = line.split('=');
  if (key && val.length) envVars[key.trim()] = val.join('=').trim().replace(/^"|"$/g, '');
});

const admin = require('firebase-admin');
admin.initializeApp({
  credential: admin.credential.cert({
    projectId: envVars.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    clientEmail: envVars.FIREBASE_CLIENT_EMAIL,
    privateKey: envVars.FIREBASE_PRIVATE_KEY ? envVars.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') : undefined
  })
});
const db = admin.firestore();
db.collection('settings').doc('platform').update({
  "matchPricing": [
    { "id": "tier-1", "platformFee": 20, "entryFee": 100, "pool": 180 },
    { "id": "tier-2", "platformFee": 100, "entryFee": 500, "pool": 900 },
    { "id": "tier-3", "platformFee": 300, "entryFee": 1500, "pool": 2700 },
    { "id": "tier-TEST", "platformFee": 50, "entryFee": 200, "pool": 350 }
  ]
}).then(() => {
  console.log('WRITE SUCCESS');
  process.exit(0);
}).catch(err => {
  console.error('WRITE ERROR:', err);
  process.exit(1);
});
