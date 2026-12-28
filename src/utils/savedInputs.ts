/** 이 브라우저에 저장하는 입력값의 키. 새 저장 키를 만들면 여기에 더한다. */
export const SAVED_INPUT_KEYS = [
    'yourpick-fit-conditions',
    'yourpick-pre-entry-notes',
    'yourpick-visit-checklist',
] as const;

export function clearSavedInputs(storage: Pick<Storage, 'removeItem'>): void {
    for (const key of SAVED_INPUT_KEYS) storage.removeItem(key);
}
