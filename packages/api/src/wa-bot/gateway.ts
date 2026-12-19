import type { Env } from '../env'
import { checkFonnteDevice, sendWhatsAppMessage, type FonnteDeviceCheck, type FonnteSendResult } from './fonnte'
import { checkWoowaDevice, sendWoowaMessage } from './woowa'

export type WaGatewayProvider = 'fonnte' | 'woowa'

export function normalizeWaGatewayProvider(raw: unknown): WaGatewayProvider | null {
  if (raw === undefined || raw === null || raw === '') return 'fonnte'
  if (typeof raw !== 'string') return null
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'fonnte' || normalized === 'woowa') return normalized
  return null
}

export function formatProviderLabel(provider: WaGatewayProvider): string {
  return provider === 'woowa' ? 'WooWA' : 'Fonnte'
}

export async function checkGatewayDevice(
  env: Pick<Env, 'WA_FONNTE_BASE_URL' | 'WA_WOOWA_BASE_URL'>,
  provider: WaGatewayProvider,
  token: string,
  customBaseUrl?: string | null,
): Promise<FonnteDeviceCheck> {
  if (provider === 'woowa') {
    return checkWoowaDevice(env, token, customBaseUrl)
  }
  return checkFonnteDevice(env, token)
}

export async function sendGatewayMessage(
  env: Pick<Env, 'WA_FONNTE_BASE_URL' | 'WA_WOOWA_BASE_URL'>,
  provider: WaGatewayProvider,
  token: string,
  target: string,
  message: string,
  options: {
    customBaseUrl?: string | null
    inboxId?: string
    typing?: boolean
    duration?: number
    delay?: string
  } = {},
): Promise<FonnteSendResult> {
  if (provider === 'woowa') {
    return sendWoowaMessage(env, token, target, message, options.customBaseUrl)
  }
  return sendWhatsAppMessage(env, token, target, message, {
    inboxId: options.inboxId,
    typing: options.typing,
    duration: options.duration,
    delay: options.delay,
  })
}
