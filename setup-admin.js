const admin = require('firebase-admin');

const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n');

admin.initializeApp({
  credential: admin.credential.cert({ projectId, clientEmail, privateKey })
});

async function run() {
  const email = 'admin@ludox.com';
  const password = 'Admin@123456';

  console.log('Checking Auth status for project:', projectId);
  
  try {
    let userRecord;
    try {
      userRecord = await admin.auth().getUserByEmail(email);
      console.log('Existing Admin found, updating password...');
      await admin.auth().updateUser(userRecord.uid, { password });
    } catch (e) {
      if (e.code === 'auth/user-not-found') {
        console.log('Creating admin in Auth...');
        userRecord = await admin.auth().createUser({
          email,
          password,
          displayName: 'System Admin',
          emailVerified: true
        });
      } else {
        throw e;
      }
    }

    console.log('Admin UID:', userRecord.uid);

    await admin.firestore().collection('users').doc(userRecord.uid).set({
      uid: userRecord.uid,
      fullName: 'System Admin',
      email: email,
      phoneNumber: '+919999999999',
      role: 'ADMIN',
      balance: 100000,
      lockedBalance: 0,
      kycStatus: 'VERIFIED',
      createdAt: Date.now()
    }, { merge: true });

    console.log('SUCCESS: Admin account created in Auth and Firestore!');
    console.log('Admin Email: admin@ludox.com');
    console.log('Admin Password: Admin@123456');
    process.exit(0);
  } catch (err) {
    console.error('Error:', err.message);
    process.exit(1);
  }
}

run();
