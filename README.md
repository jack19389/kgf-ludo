# LUDOX Premium Gaming Platform

A complete production-style Ludo gaming platform built with Next.js and Firebase.

## Architecture & Tech Stack

- **Frontend**: Next.js 14+ (App Router), React, Tailwind CSS, Framer Motion
- **Backend**: Next.js API Routes (Serverless) + Firebase Admin SDK
- **Database**: Firebase Firestore
- **Authentication**: Firebase Auth (Phone OTP)
- **Payments**: PhonePe PG integration with Mock Mode support
- **Ludo Integration**: Abstracted LudoProvider with Mock Mode support

## Security Overview

The platform is designed with a "Backend is Authority" architecture:
1. **Never trust the client**: Wallet balances, match results, and payment statuses are strictly handled server-side. All mutating API routes verify the caller's Firebase ID token (`Authorization: Bearer <idToken>`) — user identity is never taken from the request body.
2. **Idempotency**: Webhooks and match settlement APIs are designed to prevent duplicate coin crediting. In production the webhook always requires a valid PhonePe checksum.
3. **Firestore Security Rules**: Disallow any direct client modification to `users`, `payments`, `matches`, and `coinTransactions`. User profile creation is validated server-side rules (role must be `USER`, balances must start at 0) to prevent privilege escalation.

## Setup & Installation

### 1. Prerequisites
Ensure you have Node.js 18+ installed on your system.

### 2. Environment Variables
Copy the `.env.example` file to `.env.local`:
```bash
cp .env.example .env.local
```

Fill in your actual Firebase, PhonePe, and Ludo provider credentials. 

### 3. Firebase Setup
1. Create a Firebase project.
2. Enable **Firestore**, **Authentication (Phone)**, and **Storage**.
3. Generate a new Private Key from Project Settings > Service Accounts.
4. Add the `FIREBASE_CLIENT_EMAIL` and `FIREBASE_PRIVATE_KEY` to your `.env.local`.

### 4. Install Dependencies
```bash
npm install
```

### 5. Run Locally
```bash
npm run dev
```

## Mock Modes (Local Development)

To facilitate rapid development without requiring actual payment or match API keys:
- Set `PAYMENT_MODE=mock` in `.env.local` to bypass PhonePe and simulate payment processing.
- Set `LUDO_PROVIDER=mock` in `.env.local` to automatically generate mock room codes and game results.

## Deployment

Deploy this Next.js app to Vercel or Firebase Hosting with Cloud Functions. 
Ensure all environment variables in `.env.local` are transferred to your production hosting environment.
