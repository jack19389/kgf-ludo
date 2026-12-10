const admin = require('firebase-admin');

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');

admin.initializeApp({
  credential: admin.credential.cert({ projectId, clientEmail, privateKey })
});

async function run() {
  const targetEmail = 'jack19389672@gmail.com';
  console.log(`Promoting ${targetEmail} to ADMIN...`);

  try {
    let userRecord;
    try {
      userRecord = await admin.auth().getUserByEmail(targetEmail);
      console.log(`Found existing Auth user: UID = ${userRecord.uid}`);
    } catch (e) {
      if (e.code === 'auth/user-not-found') {
        console.log(`User not found in Auth. Checking Firestore...`);
      } else {
        throw e;
      }
    }

    let uid = userRecord ? userRecord.uid : null;

    if (!uid) {
      // Check if user exists in Firestore by email field
      const userSnap = await admin.firestore().collection('users').where('email', '==', targetEmail).get();
      if (!userSnap.empty) {
        uid = userSnap.docs[0].id;
        console.log(`Found Firestore document matching email: UID = ${uid}`);
      }
    }

    if (!uid) {
      console.log(`Creating user in Firebase Auth with default password...`);
      userRecord = await admin.auth().createUser({
        email: targetEmail,
        password: 'Admin@123456',
        displayName: 'Jack Admin',
        emailVerified: true
      });
      uid = userRecord.uid;
      console.log(`Created new Auth user: UID = ${uid}`);
    }

    // Update Firestore document
    const userRef = admin.firestore().collection('users').doc(uid);
    const docSnap = await userRef.get();
    
    const updateData = {
      uid: uid,
      email: targetEmail,
      role: 'ADMIN',
      updatedAt: Date.now()
    };

    if (!docSnap.exists) {
      updateData.fullName = userRecord?.displayName || 'Jack Admin';
      updateData.displayName = userRecord?.displayName || 'Jack Admin';
      updateData.balance = 50000;
      updateData.lockedBalance = 0;
      updateData.kycStatus = 'VERIFIED';
      updateData.createdAt = Date.now();
    }

    await userRef.set(updateData, { merge: true });

    // Set custom claims
    await admin.auth().setCustomUserClaims(uid, { admin: true, role: 'ADMIN' });

    console.log(`SUCCESS: ${targetEmail} has been granted ADMIN privileges!`);
    console.log(`Firestore user document updated with role = "ADMIN".`);
    process.exit(0);
  } catch (err) {
    console.error('Error promoting admin:', err);
    process.exit(1);
  }
}

run();
