import {Directory, File, Paths} from 'expo-file-system';
import {requireOptionalNativeModule} from 'expo';
export type PreparedImage = {path: string; previewPath: string; width: number; height: number};
type Runtime = {
 sharePhoto?(uri: string): Promise<boolean>;
 prepareImage(uri: string): Promise<PreparedImage>;
 copyMetadata(source: string, destination: string, location: boolean): Promise<boolean>;
 beginExport(title: string): Promise<boolean>; endExport(): Promise<boolean>;
 foodGravityZ?(): Promise<number | null>;
 levelAngle(): Promise<number | null>; stopLevel?(): Promise<boolean>;
};
export const editorRuntime = requireOptionalNativeModule<Runtime>('BFCamPoseDetector');
export async function prepareEditorImage(uri: string) {
 if (!editorRuntime?.prepareImage) throw new Error('請更新安裝本次原生開發版以使用相簿與草稿。');
 return editorRuntime.prepareImage(uri);
}
export async function copyPhotoMetadata(source: string, destination: string, location: boolean) {
 if (!editorRuntime?.copyMetadata) throw new Error('此安裝版本不支援保留照片資訊，請更新 App。');
 if (!await editorRuntime.copyMetadata(source, destination, location)) throw new Error('無法保留照片資訊');
}
export function removeEditorFile(path?: string | null) {
 if (!path) return;
 const file = new File(path.startsWith('file://') ? path : `file://${path}`);
 // Only files owned by this app can be deleted, never a gallery original.
 if (![Paths.cache.uri, Paths.document.uri].some(root => file.uri.startsWith(root)) || !/bfcam-(source|preview|edited)-/.test(file.name)) return;
 try {if (file.exists) file.delete();} catch { /* Cleanup cannot hide a saved photo. */ }
}
export function cleanupEditorFiles(excludedPath?: string) {
 const excluded = excludedPath?.replace(/^file:\/\//, '');
 for (const directory of [new Directory(Paths.cache), new Directory(Paths.document)]) {
  try {for (const file of directory.list()) {
   if (file instanceof File && /^(bfcam-(source|preview|edited)-)/.test(file.name) && file.uri.replace(/^file:\/\//, '') !== excluded && file.modificationTime && Date.now() - file.modificationTime > 7 * 86400000) removeEditorFile(file.uri);
  }} catch { /* A missing cache is harmless. */ }
 }
}
