import AsyncStorage from '@react-native-async-storage/async-storage';

export const EXPORT_RECOVERY_KEY = '@bfcam/export-recovery/v1';

export type ExportRecovery = {version: 1; operation: 'save' | 'share'; sourcePath: string; startedAt: number};

export async function markExportStarted(operation: ExportRecovery['operation'], sourcePath: string) {
  const marker: ExportRecovery = {version: 1, operation, sourcePath, startedAt: Date.now()};
  await AsyncStorage.setItem(EXPORT_RECOVERY_KEY, JSON.stringify(marker));
}

export async function clearExportRecovery() {
  await AsyncStorage.removeItem(EXPORT_RECOVERY_KEY);
}

export async function consumeExportRecovery(): Promise<ExportRecovery | null> {
  const stored = await AsyncStorage.getItem(EXPORT_RECOVERY_KEY);
  if (!stored) return null;
  await clearExportRecovery();
  try {
    const value = JSON.parse(stored) as Partial<ExportRecovery>;
    if (value.version !== 1 || (value.operation !== 'save' && value.operation !== 'share') || typeof value.sourcePath !== 'string' || !value.sourcePath || typeof value.startedAt !== 'number') return null;
    return value as ExportRecovery;
  } catch {
    return null;
  }
}
