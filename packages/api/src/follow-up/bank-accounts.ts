import {
  normalizeCode,
  validateProductBankAccounts,
  type OrderOnlineBankAccount,
} from '@dvflow/shared'
import { ApiFailure } from '../http/errors'
import { ok, readJsonObject, readString } from '../http/response'
import { assertProductAccess, productAccess, requireAnyPermission } from '../permissions'
import type { RouteContext } from '../router'

/**
 * PUT /api/follow-up/bank-accounts
 *
 * Simpan informasi rekening bank (`{bank_accounts}`) di level Produk (`public.products.bank_accounts`).
 * Boleh diubah oleh user berizin `operasional.order` atau `config.produk` yang tidak terkunci
 * ke satu akun advertiser saja, dengan cakupan produk (`assertProductAccess`).
 */
export async function saveProductBankAccounts(context: RouteContext): Promise<Response> {
  const actor = await requireAnyPermission(context, ['operasional.order', 'config.produk'])
  if (actor.advertiser_id) {
    throw new ApiFailure(
      'FORBIDDEN',
      undefined,
      'Pengaturan rekening bank produk hanya dapat diubah oleh Admin, Manajer, Pimpro, atau Owner.',
    )
  }
  const access = await productAccess(context, actor)
  const body = await readJsonObject(context.request)

  const productCode = normalizeCode((readString(body, 'product_code') ?? '').trim())
  if (productCode === '') {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, 'Kode produk wajib dipilih.')
  }
  assertProductAccess(access, productCode)

  const validation = validateProductBankAccounts(body['bank_accounts'])
  if (!validation.ok) {
    throw new ApiFailure('INVALID_ARGUMENT', undefined, validation.message)
  }

  const products = await context.db.selectRows<{
    id: string
    code: string
    name: string
  }>('products', {}, 'id,code,name')
  const product = products.find((p) => normalizeCode(p.code) === productCode)
  if (!product) {
    throw new ApiFailure('RESOURCE_NOT_FOUND', `product=${productCode}`)
  }

  const savedValue: OrderOnlineBankAccount[] | null =
    validation.value.length > 0 ? validation.value : null

  await context.db.updateRows(
    'products',
    { id: `eq.${product.id}` },
    {
      bank_accounts: savedValue,
      updated_at: context.now.toISOString(),
    },
  )

  return ok({
    product_code: product.code,
    bank_accounts: validation.value,
  })
}
