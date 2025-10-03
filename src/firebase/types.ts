import { FieldValue, Timestamp } from 'firebase-admin/firestore';

export interface TelegramUserRecord {
  telegram_user_id: number;
  username?: string | null;
  registered_at?: Timestamp | FieldValue;
  sub_organization_id?: string;
  wallet_id?: string;
  wallet_name?: string;
  addresses?: Record<string, string[]>;
  portfolio?: {
    spot?: Record<string, {
      assetName: string;
      assetAddress: string;
      amountAtomic: string;
      amount: string; // human-readable
      updated_at: Timestamp | FieldValue;
    }>;
  };
}