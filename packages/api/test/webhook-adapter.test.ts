import { describe, expect, it } from 'vitest'
import { adaptOrderOnlineApiOrder, adaptOrderOnlineWebhook, toIsoTimestamp } from '../src/webhooks/adapter'
import { coFormOrder, storefrontOrder } from './fixtures/orderonline'

function expectOk(outcome: ReturnType<typeof adaptOrderOnlineWebhook>) {
  if (!outcome.ok) throw new Error(`adapter menolak: ${outcome.reason}`)
  return outcome
}

function expectFailure(outcome: ReturnType<typeof adaptOrderOnlineWebhook>) {
  if (outcome.ok) throw new Error('adapter seharusnya menolak')
  return outcome
}

describe('adapter: envelope CO Form', () => {
  it('memetakan key yang teramati menjadi objek kanonik', () => {
    const adapted = expectOk(adaptOrderOnlineWebhook(coFormOrder()))

    expect(adapted.shape).toBe('co_form')
    expect(adapted.value).toEqual({
      orderId: '281343516',
      customerName: 'Budi Pengunjung',
      phone: '+628080080808',
      email: 'budi.pengunjung@example.com',
      // product_raw = nama produk di OrderOnline (keputusan pengguna 2026-10-13)
      productRaw: 'Test',
      rawStatus: 'pending',
      paymentMethod: 'bank_transfer',
      paymentProvider: null,
      paymentIdentifier: 'bank_transfer',
      paymentLinkUrl: null,
      checkoutMeta: {
        product_price: 10000,
        unique_code_type: 'decrease',
        customer_address: 'Jl. Test',
        customer_province: 'Jawa Barat',
        customer_city: 'Kota Bandung',
        customer_zip: '40184',
      },
      grossAmount: 22000,
      quantity: null,
      sourceCreatedAt: '2026-09-15T02:31:33Z',
      sourceUpdatedAt: '2026-09-15T02:31:33Z',
    })
  })

  it('mengekstrak paymentLinkUrl (instant) dan seluruh checkout_meta OrderOnline', () => {
    const adapted = expectOk(
      adaptOrderOnlineWebhook(
        coFormOrder({
          user_id: '5b18dd619f05aa772122b262',
          _id: '6aa8ae0573f13d620207ff25',
          payment: { method: 'instant', channels: ['bca_va'], type: 'va', status: 'unpaid' },
          unique_code_price: { type: 'increase', unique_code: 321 },
          coupon: { id: 'c1', code: 'HEMAT50', discount: 50000 },
          bump: { checked: true, name: 'Modul VIP', price: 49000 },
          customer_data: {
            name: 'Ani',
            phone: '+62812345678',
            email: 'ani@example.com',
            variation: 'Paket Gold',
            notes: 'Kursi depan',
            address: 'Jl. Sudirman 10',
            province_name: 'DKI Jakarta',
            city_name: 'Jakarta Selatan',
            subdistrict_name: 'Setiabudi',
            zip: '12910',
            meta: [
              { name: 'f1', label: 'Profesi', value: 'Owner' },
              { name: 'f2', label: 'Kosong', value: '   ' },
            ],
          },
        }),
      ),
    )

    expect(adapted.value.paymentLinkUrl).toBe(
      'https://payments.orderonline.id/?uid=5b18dd619f05aa772122b262&sub=6aa8ae0573f13d620207ff25',
    )
    expect(adapted.value.checkoutMeta).toEqual({
      oo_user_id: '5b18dd619f05aa772122b262',
      oo_submission_id: '6aa8ae0573f13d620207ff25',
      product_price: 10000,
      unique_code: 321,
      unique_code_type: 'increase',
      coupon_code: 'HEMAT50',
      coupon_discount: 50000,
      bump_name: 'Modul VIP',
      bump_price: 49000,
      variation: 'Paket Gold',
      notes: 'Kursi depan',
      customer_address: 'Jl. Sudirman 10',
      customer_province: 'DKI Jakarta',
      customer_city: 'Jakarta Selatan',
      customer_district: 'Setiabudi',
      customer_zip: '12910',
      customer_fields: [{ label: 'Profesi', value: 'Owner' }],
      payment_channels: ['bca_va'],
      payment_type: 'va',
    })

    // Bump tidak dicentang -> tidak disimpan ke checkoutMeta
    const noBump = expectOk(
      adaptOrderOnlineWebhook(
        coFormOrder({
          bump: { checked: false, name: 'Modul VIP', price: 49000 },
        }),
      ),
    )
    expect(noBump.value.checkoutMeta?.bump_name).toBeUndefined()
    expect(noBump.value.checkoutMeta?.bump_price).toBeUndefined()
  })

  it('TIDAK membaca payment.status sebagai status order (PRD §52)', () => {
    const unpaid = expectOk(adaptOrderOnlineWebhook(coFormOrder()))
    expect(unpaid.value.rawStatus).toBe('pending')

    // Walaupun payment.status berubah, rawStatus tetap dari `status` order.
    const paidPayment = expectOk(
      adaptOrderOnlineWebhook(coFormOrder({ payment: { method: 'instant', channels: ['gopay'], status: 'paid' }, status: 'processing' })),
    )
    expect(paidPayment.value.rawStatus).toBe('processing')
    expect(paidPayment.value.paymentIdentifier).toBe('gopay')
  })

  describe('e-payment: method "instant" + kode channel di payment.channels (VA-1/A16)', () => {
    const instant = (channels: unknown) =>
      adaptOrderOnlineWebhook(coFormOrder({ payment: { method: 'instant', data: [], channels, status: 'paid' }, status: 'processing' }))

    it('satu kode channel dikenal -> identifier = kode itu', () => {
      const adapted = expectOk(instant(['bca_va']))
      expect(adapted.value.paymentMethod).toBe('instant')
      expect(adapted.value.paymentIdentifier).toBe('bca_va')
      expect(adapted.paymentChannels).toEqual(['bca_va'])
      expect(adapted.warnings).not.toContain('payment_channel_undetermined')
    })

    it('Mandiri dikirim sebagai echannel', () => {
      expect(expectOk(instant(['echannel'])).value.paymentIdentifier).toBe('echannel')
    })

    it.each([[[]], [['bca_va', 'gopay']], [['qris_unknown']], [[{ code: 'bca_va' }]]])('channels %j -> tetap "instant" + warning (tidak menebak)', (channels) => {
      const adapted = expectOk(instant(channels))
      expect(adapted.value.paymentIdentifier).toBe('instant')
      expect(adapted.warnings).toContain('payment_channel_undetermined')
    })

    it('bank_transfer tidak terpengaruh channels', () => {
      const adapted = expectOk(adaptOrderOnlineWebhook(coFormOrder({ payment: { method: 'bank_transfer', channels: ['bca_va'], status: 'unpaid' } })))
      expect(adapted.value.paymentIdentifier).toBe('bank_transfer')
    })
  })

  it('menolak envelope dengan type yang bukan "order"', () => {
    const failure = expectFailure(adaptOrderOnlineWebhook(coFormOrder({}, { type: 'customer' })))
    expect(failure.reason).toBe('UNSUPPORTED_TYPE')
    expect(failure.detail).toBe('customer')
  })

  it('order_id boleh angka maupun teks', () => {
    expect(expectOk(adaptOrderOnlineWebhook(coFormOrder({ order_id: '281343516' }))).value.orderId).toBe('281343516')
    expect(expectOk(adaptOrderOnlineWebhook(coFormOrder({ order_id: 281343516 }))).value.orderId).toBe('281343516')
  })

  it('field yang hilang menjadi null, BUKAN dicari "yang mirip"', () => {
    const adapted = expectOk(
      adaptOrderOnlineWebhook(coFormOrder({ customer_data: {}, payment: {}, updated_at: undefined })),
    )
    expect(adapted.value.customerName).toBeNull()
    expect(adapted.value.phone).toBeNull()
    expect(adapted.value.email).toBeNull()
    expect(adapted.value.paymentMethod).toBeNull()
    expect(adapted.value.paymentIdentifier).toBeNull()
    // updated_at hilang -> jatuh ke created_at, bukan null
    expect(adapted.value.sourceUpdatedAt).toBe('2026-09-15T02:31:33Z')
  })
})

describe('adapter: dokumen storefront', () => {
  it('mengenali bentuk tanpa envelope dan memakai label provider sebagai identifier', () => {
    const adapted = expectOk(adaptOrderOnlineWebhook(storefrontOrder()))

    expect(adapted.shape).toBe('storefront')
    expect(adapted.value.orderId).toBe('283033796')
    expect(adapted.value.grossAmount).toBe(384942)
    expect(adapted.value.paymentMethod).toBe('bank_transfer')
    expect(adapted.value.paymentProvider).toBe('BCA')
    expect(adapted.value.paymentIdentifier).toBe('BCA')
    expect(adapted.value.sourceCreatedAt).toBe('2026-10-06T09:18:47.000Z')
  })

  it('product_raw DIBIARKAN null karena order memuat banyak produk (VA-1 butir 4)', () => {
    const adapted = expectOk(adaptOrderOnlineWebhook(storefrontOrder()))

    expect(adapted.value.productRaw).toBeNull()
    expect(adapted.warnings).toContain('storefront_product_raw_undetermined')
  })
})

describe('adapter: penolakan payload', () => {
  it('body bukan objek ditolak', () => {
    for (const body of [null, 'teks', 42, []]) {
      expect(expectFailure(adaptOrderOnlineWebhook(body)).reason).toBe('NOT_AN_OBJECT')
    }
  })

  it('order_id hilang / tidak masuk akal ditolak', () => {
    for (const orderId of [undefined, null, '', '   ', '12 34', -1, 1.5]) {
      expect(expectFailure(adaptOrderOnlineWebhook(coFormOrder({ order_id: orderId }))).reason).toBe('MISSING_ORDER_ID')
    }
  })

  it('status order hilang ditolak', () => {
    expect(expectFailure(adaptOrderOnlineWebhook(coFormOrder({ status: undefined }))).reason).toBe('MISSING_STATUS')
  })

  it('total_price hilang atau bukan angka ditolak', () => {
    for (const total of [undefined, null, 'abc', -5]) {
      expect(expectFailure(adaptOrderOnlineWebhook(coFormOrder({ total_price: total }))).reason).toBe(
        'MISSING_GROSS_AMOUNT',
      )
    }
  })

  it('total_price berupa teks angka diterima', () => {
    expect(expectOk(adaptOrderOnlineWebhook(coFormOrder({ total_price: '22000' }))).value.grossAmount).toBe(22000)
  })

  it('gross 0 diterima tetapi ditandai peringatan', () => {
    const adapted = expectOk(adaptOrderOnlineWebhook(coFormOrder({ total_price: 0 })))
    expect(adapted.value.grossAmount).toBe(0)
    expect(adapted.warnings).toContain('gross_amount_zero')
  })
})

describe('adapter: normalisasi timestamp', () => {
  it('"YYYY-MM-DD HH:mm:ss" diperlakukan UTC (keputusan VA-1)', () => {
    expect(toIsoTimestamp('2026-09-15 02:31:33')).toBe('2026-09-15T02:31:33Z')
  })

  it('Extended JSON `$date` dipakai apa adanya', () => {
    expect(toIsoTimestamp({ $date: '2026-10-06T09:18:47.000Z' })).toBe('2026-10-06T09:18:47.000Z')
  })

  it('ISO-8601 dengan offset dipertahankan', () => {
    expect(toIsoTimestamp('2026-10-06T09:18:47+07:00')).toBe('2026-10-06T09:18:47+07:00')
  })

  it('nilai yang tidak dapat dipastikan menjadi null, bukan ditebak', () => {
    for (const value of [null, undefined, '', '   ', 'kemarin', '15/09/2026', 42, {}, { $date: 5 }, []]) {
      expect(toIsoTimestamp(value)).toBeNull()
    }
  })
})

describe('adapter: jumlah tiket (A19)', () => {
  const withQuantity = (quantity: unknown) =>
    adaptOrderOnlineWebhook(coFormOrder({ customer_data: { name: 'Budi', quantity } }))
  it.each([[3, 3], ['2', 2], [1, 1]])('customer_data.quantity %j -> %j', (input, expected) => {
    expect(expectOk(withQuantity(input)).value.quantity).toBe(expected)
  })
  it.each([[0], [-1], [1.5], ['abc'], [null], [20000]])('nilai tidak wajar %j -> null (tidak menebak)', (input) => {
    expect(expectOk(withQuantity(input)).value.quantity).toBeNull()
  })
})

describe('adapter: dokumen REST API /v1/orders/{id}', () => {
  it('memetakan detail order dengan gross_revenue saat total_price tidak dikirim', () => {
    const adapted = expectOk(
      adaptOrderOnlineApiOrder({
        data: {
          order_id: '288397155',
          status: 'processing',
          created_at: '2026-12-16 22:30:36',
          gross_revenue: 150000,
          product_data: { name: 'MTIX02SO61 - S1 - Malang' },
          customer_data: { name: 'Siti', phone: '+628123', email: 'siti@example.com', quantity: 1 },
          payment: { method: 'instant_payment', channels: ['other_qris'] },
        },
      }),
    )

    expect(adapted.shape).toBe('api_detail')
    expect(adapted.value.orderId).toBe('288397155')
    expect(adapted.value.rawStatus).toBe('processing')
    expect(adapted.value.grossAmount).toBe(150000)
    expect(adapted.value.productRaw).toBe('MTIX02SO61 - S1 - Malang')
    expect(adapted.value.paymentIdentifier).toBe('instant_payment')
    expect(adapted.paymentChannels).toEqual(['other_qris'])
    expect(adapted.value.sourceCreatedAt).toBe('2026-12-16T22:30:36Z')
  })
})
