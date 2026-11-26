/** Search/dedupe key: NFD, strip combining marks, đ→d, lowercase. */
export const fold = (s: string): string =>
  (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** fold, then keep Unicode letters/digits only (Latin result = [a-z0-9]). NFC re-joins marks fold keeps, e.g. kana dakuten. */
export const key = (s: string): string => fold(s).normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');
