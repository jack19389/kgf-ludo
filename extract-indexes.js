const fs = require('fs');
const envStr = fs.readFileSync('.env.local', 'utf8');
envStr.split('\n').forEach(line => {
  const match = line.match(/^([^=]+)=(.*)$/);
  if (match) {
    process.env[match[1]] = match[2].replace(/^["'](.*)["']$/, '$1');
  }
});

const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

async function run() {
  const privateKey = process.env.FIREBASE_PRIVATE_KEY
    ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
    : undefined;

  initializeApp({
    credential: cert({
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: privateKey,
    })
  });

  const db = getFirestore();
  const links = [];

  const addLink = (err, description) => {
    const match = err.message.match(/https:\/\/console\.firebase\.google\.com[^\s]*/);
    if (match) {
      links.push(`- **${description}**: [Create Index](${match[0]})`);
    } else {
      console.log('No link found in error:', err.message);
    }
  };

  try {
    await db.collection('publicGames').where('creatorId', '==', 'test').where('status', '==', 'WAITING').get();
  } catch (e) {
    addLink(e, 'Game Limit Check (publicGames: creatorId, status)');
  }

  try {
    await db.collection('matches').where('playerA', '==', 'test').where('status', 'in', ['WAITING_FOR_PLAYER', 'MATCH_READY', 'WAITING_FOR_ROOM_CODE', 'ROOM_CODE_SUBMITTED', 'PLAYING', 'RESULT_PENDING']).get();
  } catch (e) {
    addLink(e, 'Active Match Check Player A (matches: playerA, status)');
  }

  try {
    await db.collection('matches').where('playerB', '==', 'test').where('status', 'in', ['WAITING_FOR_PLAYER', 'MATCH_READY', 'WAITING_FOR_ROOM_CODE', 'ROOM_CODE_SUBMITTED', 'PLAYING', 'RESULT_PENDING']).get();
  } catch (e) {
    addLink(e, 'Active Match Check Player B (matches: playerB, status)');
  }

  try {
    await db.collection('publicGames').where('status', '==', 'WAITING').where('entryFee', '==', 50).get();
  } catch (e) {
    addLink(e, 'Quick Play Matchmaking (publicGames: status, entryFee)');
  }

  try {
    await db.collection('matches').where('status', '==', 'WAITING_FOR_PLAYER').where('entryAmount', '==', 50).get();
  } catch (e) {
    addLink(e, 'Matchmaking (matches: status, entryAmount)');
  }

  console.log('\n\n--- REQUIRED FIREBASE INDEXES ---');
  links.forEach(l => console.log(l));
  console.log('---------------------------------');
}

run().catch(console.error);
