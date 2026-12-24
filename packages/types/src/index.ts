/**
 * @yiveno/types
 *
 * 共享 TypeScript 类型与跨端契约常量
 */

export type {
  Subscription,
  SubscriptionSource,
  SubscriptionStatus,
  SubscriptionTier,
  SubscriptionVerificationStatus
} from './subscription'

export type { PaymentRecord, PaymentStatus } from './payment'

export type { BillingPlanId } from './billing-plan'

export {
  WORKER_ROUTE_PREFIX,
  WORKER_ROUTES,
  WORKER_ROUTE_PATHS,
  type WorkerRoutePrefix,
  type WorkerRoutePath
} from './worker-routes'

export {
  WORKER_ERROR_CODES,
  WORKER_ERROR_CODE_VALUES,
  type WorkerErrorCode
} from './worker-error-codes'

export {
  BRIDGE_MESSAGE_TYPES,
  BRIDGE_MESSAGE_TYPE_VALUES,
  YIVENO_AUTH_DEVICE_HANDOFF,
  YIVENO_EXTENSION_AUTH_STATUS_PROBE,
  type BridgeMessageType
} from './bridge-messages'

export { SUBSCRIPTION_TIERS, HOSTED_QUOTA_TIERS, type HostedQuotaTier } from './tier'

export {
  STORAGE_KEYS,
  STORAGE_KEY_INVENTORY,
  STORAGE_KEY_EXACT_VALUES,
  STORAGE_KEYS_CLEAR_ON_SIGN_OUT,
  STORAGE_KEY_PREFIXES_CLEAR_ON_SIGN_OUT,
  type StorageKeyInventoryEntry,
  type StorageKeyConstant
} from './storage-key-inventory'
