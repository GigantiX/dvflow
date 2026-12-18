import type { Db } from '../db/types'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject } from '../http/response'
import { requirePermission } from '../permissions'
import type { RouteContext } from '../router'

export const FOLLOW_UP_MASTER_SETTING_KEY = 'follow_up_master_enabled'

/**
 * Baca status Master Switch Auto-FU global dari `public.app_settings`.
 * Default selalu `false` (fail-closed) bila baris belum ada atau nilainya bukan `'true'`.
 */
export async function getFollowUpMasterEnabled(db: Db): Promise<boolean> {
  const rows = await db.selectRows<{ key: string; value_text: string | null }>(
    'app_settings',
    { key: `eq.${FOLLOW_UP_MASTER_SETTING_KEY}` },
    'key,value_text',
  )
  return rows[0]?.value_text === 'true'
}

/**
 * POST /api/follow-up/queue/master
 *
 * Saklar ON/OFF utama pengiriman Auto-FU WhatsApp (seluruh produk).
 * Hanya boleh diubah oleh pengguna berizin `operasional.order` yang tidak terkunci
 * ke satu akun advertiser saja.
 */
export async function setFollowUpMasterToggle(context: RouteContext): Promise<Response> {
  const actor = await requirePermission(context, 'operasional.order')
  if (actor.advertiser_id) {
    throw new ApiFailure(
      'FORBIDDEN',
      undefined,
      'Pengaturan saklar utama Auto-FU hanya dapat diubah oleh Admin, Manajer, atau Owner.',
    )
  }

  const body = await readJsonObject(context.request)
  if (typeof body['enabled'] !== 'boolean') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Field enabled wajib bernilai boolean (true/false).')
  }
  const enabled = body['enabled']
  const valueText = enabled ? 'true' : 'false'
  const nowIso = context.now.toISOString()

  const existing = await context.db.selectRows<{ key: string }>(
    'app_settings',
    { key: `eq.${FOLLOW_UP_MASTER_SETTING_KEY}` },
    'key',
  )
  if (existing.length === 0) {
    await context.db.insertRow(
      'app_settings',
      {
        key: FOLLOW_UP_MASTER_SETTING_KEY,
        value_text: valueText,
        updated_by: actor.id,
        updated_at: nowIso,
      },
      'key',
    )
  } else {
    await context.db.updateRows(
      'app_settings',
      { key: `eq.${FOLLOW_UP_MASTER_SETTING_KEY}` },
      {
        value_text: valueText,
        updated_by: actor.id,
        updated_at: nowIso,
      },
    )
  }

  return ok({ master_enabled: enabled })
}
