const MEDIA_KEY =
  /^media\/\d{4}\/(0[1-9]|1[0-2])\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpeg|jpg|png|webp|avif)$/i;

export const isSafeStorageKey = (key: string): boolean => MEDIA_KEY.test(key);

export const assertSafeStorageKey = (key: string): void => {
  if (!isSafeStorageKey(key)) throw new Error('Invalid storage key');
};
