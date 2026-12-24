/** The import-free route flag shared by build scripts and the initial browser entry. */
export const isServicePageFlagOn = (value: string | undefined): boolean => value?.trim() === 'true';
