import type { Logger } from 'pino';
import { GeneralAptosClient } from '../aptos/apps/general/client.js';
import type { FirebaseClient } from '../firebase/client.js';
import type { RedisService } from '../redis/client.js';

// BotContext contains all the necessary context for command handlers.
export interface BotContext {
    logger: Logger;
    aptosClient: GeneralAptosClient;
    firebaseClient: FirebaseClient;
    redis: RedisService;
}
