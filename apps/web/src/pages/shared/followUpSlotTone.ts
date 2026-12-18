const FOLLOW_UP_SLOT_USED_CLASSES: Record<number, string> = {
  1: 'border-sky-500/50 bg-sky-500/15 text-sky-700',
  2: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700',
  3: 'border-amber-500/60 bg-amber-500/15 text-amber-800',
  4: 'border-orange-500/60 bg-orange-500/15 text-orange-700',
  5: 'border-violet-500/50 bg-violet-500/15 text-violet-700',
  6: 'border-rose-500/50 bg-rose-500/15 text-rose-700',
}

/** Kelas warna pembeda per tahap FU (W=biru, P=hijau, FU1=kuning, FU2=oranye, FU3=ungu, FU4=merah muda). */
export function followUpSlotUsedClass(slot: number): string {
  return FOLLOW_UP_SLOT_USED_CLASSES[slot] ?? 'border-success/40 bg-success-soft text-success'
}
