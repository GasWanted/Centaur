import { env } from '../config.js';
import { AuthenticationError } from '../errors.js';
import { TELEGRAM_USERS_DB } from './constants.js';
import { initializeApp, cert, App, getApps } from 'firebase-admin/app';
import { getFirestore, Firestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { Logger } from 'pino';
import { TelegramUserRecord } from './types.js';

/** Client to interact with Firebase Firestore. */
export class FirebaseClient {
  private app: App | null = null;
  private db: Firestore | null = null;
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child ? logger.child({ component: 'firebase' }) as Logger : logger;

    // Attempt authentication on construction
    this.authenticate();
  }

  authenticate(): void {
    try {
      if (!env.FIREBASE_SERVICE_KEY) {
        throw new Error('FIREBASE_SERVICE_KEY is not set');
      }
      const decoded = Buffer.from(env.FIREBASE_SERVICE_KEY, 'base64').toString('utf-8');
      const serviceAccount = JSON.parse(decoded);
      if (!getApps().length) {
        this.app = initializeApp({ credential: cert(serviceAccount) });
      } else {
        this.app = getApps()[0];
      }
      this.db = getFirestore(this.app);
      this.logger.info('Firebase authentication successful');
    } catch (e) {
      const errStr = `Authentication failed: ${String(e)}`;
      this.logger.error(errStr);
      throw new AuthenticationError(errStr);
    }
  }

  private ensureDb(): Firestore {
    if (!this.db) {
      throw new AuthenticationError('Firestore client not authenticated. Call authenticate() first.');
    }
    return this.db;
  }

  async getTelegramUser(telegramUserId: number): Promise<[boolean, TelegramUserRecord | null]> {
    const db = this.ensureDb();
    const col = db.collection(TELEGRAM_USERS_DB);
    const querySnap = await col.where('telegram_user_id', '==', telegramUserId).limit(1).get();
    if (querySnap.empty) {
      return [false, null];
    }
    const doc = querySnap.docs[0];
    return [true, doc.data() as TelegramUserRecord];
  }

  /** Register a new Telegram user with a sub-organization ID and Aptos wallet info. */
  async registerUserWithSubOrg(
    telegramUserId: number,
    username: string | null,
    subOrganizationId: string,
    walletId: string,
    walletName: string,
    aptosAddress: string,
  ): Promise<void> {
    if (!subOrganizationId) throw new Error('sub_organization_id cannot be empty');
    const db = this.ensureDb();
    await db.collection(TELEGRAM_USERS_DB).add({
      telegram_user_id: telegramUserId,
      username,
      sub_organization_id: subOrganizationId,
      wallet_id: walletId,
      wallet_name: walletName,
      addresses: { APTOS: [aptosAddress] },
      registered_at: FieldValue.serverTimestamp(),
    } satisfies TelegramUserRecord);
    this.logger.info({ telegramUserId, username }, 'Registered new user with sub-org');
  }

  /** Upsert a spot portfolio entry for a user. Keyed by asset address. */
  async upsertSpotAsset(
    telegramUserId: number,
    assetAddress: string,
    assetName: string,
    amountAtomic: string,
    amountHuman: string,
  ): Promise<void> {
    const db = this.ensureDb();
    const col = db.collection(TELEGRAM_USERS_DB);
    const querySnap = await col.where('telegram_user_id', '==', telegramUserId).limit(1).get();
    if (querySnap.empty) {
      this.logger.warn({ telegramUserId }, 'upsertSpotAsset: user not found');
      return;
    }
    const docRef = querySnap.docs[0].ref;
    await docRef.set({
      portfolio: {
        spot: {
          [assetAddress]: {
            assetName,
            assetAddress,
            amountAtomic,
            amount: amountHuman,
            updated_at: FieldValue.serverTimestamp(),
          }
        }
      }
    }, { merge: true });
    this.logger.info({ telegramUserId, assetAddress, amountAtomic }, 'Updated portfolio spot asset');
  }
}
