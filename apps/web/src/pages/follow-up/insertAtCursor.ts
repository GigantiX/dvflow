/**
 * Hitung hasil penyisipan placeholder tepat di posisi kursor / seleksi textarea.
 * Menghormati spasi pintar di kiri/kanan serta batas `maxLength` agar token `{{var}}`
 * tidak pernah terpotong setengah.
 */
export function computeInsertAtCursor(
  current: string,
  token: string,
  selection: { start: number; end: number } | null | undefined,
  maxLength?: number,
): { nextValue: string; nextCaret: number } {
  const rawStart = selection ? selection.start : current.length
  const rawEnd = selection ? selection.end : current.length
  const from = Math.max(0, Math.min(current.length, Math.min(rawStart, rawEnd)))
  const to = Math.max(0, Math.min(current.length, Math.max(rawStart, rawEnd)))

  const before = current.slice(0, from)
  const after = current.slice(to)

  let leading = before !== '' && !/[\s(\[{=/]$/.test(before) ? ' ' : ''
  let trailing = after !== '' && !/^[\s.,!?;:)\]}\n]/.test(after) ? ' ' : ''

  if (maxLength !== undefined && before.length + leading.length + token.length + trailing.length + after.length > maxLength) {
    if (before.length + token.length + after.length > maxLength) {
      return { nextValue: current, nextCaret: to }
    }
    if (before.length + leading.length + token.length + after.length <= maxLength) {
      trailing = ''
    } else {
      leading = ''
      trailing = ''
    }
  }

  const nextValue = `${before}${leading}${token}${trailing}${after}`
  const nextCaret = before.length + leading.length + token.length
  return { nextValue, nextCaret }
}
