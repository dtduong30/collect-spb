/** Search/dedupe key: NFD, strip combining marks, đ→d, lowercase. */
export const fold = (s: string): string =>
  (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** fold, then keep [a-z0-9] only. */
export const key = (s: string): string => fold(s).replace(/[^a-z0-9]/g, '');
