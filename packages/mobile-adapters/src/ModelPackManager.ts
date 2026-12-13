export interface PackAssetFile {
  relativePath: string;
  url: string;
  sha256: string;
  bytes: number;
  sharedDependency?: boolean;
}

export interface MobileModelPack {
  packId: string;
  version: string;
  role: 'asr' | 'tts' | 'vad';
  license: string;
  files: PackAssetFile[];
}

export interface FileSystemBridge {
  documentDirectory: string;
  exists(uri: string): Promise<boolean>;
  mkdir(uri: string): Promise<void>;
  download(url: string, destUri: string): Promise<void>;
  sha256(uri: string): Promise<string>;
  remove(uri: string): Promise<void>;
  readJson<T>(uri: string): Promise<T | null>;
  writeJson(uri: string, data: unknown): Promise<void>;
}

/**
 * Manages separate optional on-device model packs outside the base IPA/APK binary:
 * supports selective download, SHA-256 verification, version upgrades, shared weight reuse,
 * and safe removal of unreferenced packs.
 */
export class ModelPackManager {
  private fs: FileSystemBridge;
  private rootDir: string;

  constructor(fs: FileSystemBridge, rootSubdir = 'solyield-voice-packs') {
    this.fs = fs;
    this.rootDir = `${fs.documentDirectory.replace(/\/$/, '')}/${rootSubdir}`;
  }

  private registryUri(): string {
    return `${this.rootDir}/registry.json`;
  }

  async listInstalledPacks(): Promise<Record<string, { version: string; files: string[] }>> {
    return (await this.fs.readJson(this.registryUri())) ?? {};
  }

  async installPack(pack: MobileModelPack): Promise<string[]> {
    await this.fs.mkdir(this.rootDir);
    const registry = await this.listInstalledPacks();
    const installedPaths: string[] = [];

    for (const file of pack.files) {
      // Shared assets (e.g. voice embeddings / tokenizer) live in a content-addressed shared folder
      const targetUri = file.sharedDependency
        ? `${this.rootDir}/shared/${file.relativePath}`
        : `${this.rootDir}/${pack.packId}/${pack.version}/${file.relativePath}`;

      const parent = targetUri.slice(0, targetUri.lastIndexOf('/'));
      await this.fs.mkdir(parent);

      const alreadyPresent = await this.fs.exists(targetUri);
      if (alreadyPresent) {
        const hash = await this.fs.sha256(targetUri);
        if (hash === file.sha256) {
          installedPaths.push(targetUri);
          continue;
        }
      }

      await this.fs.download(file.url, targetUri);
      const verified = await this.fs.sha256(targetUri);
      if (file.sha256 && verified !== file.sha256) {
        await this.fs.remove(targetUri);
        throw new Error(`SHA-256 verification failed for ${file.relativePath}`);
      }
      installedPaths.push(targetUri);
    }

    registry[pack.packId] = {
      version: pack.version,
      files: installedPaths,
    };
    await this.fs.writeJson(this.registryUri(), registry);
    return installedPaths;
  }

  async removePack(packId: string): Promise<void> {
    const registry = await this.listInstalledPacks();
    const entry = registry[packId];
    if (!entry) return;

    const otherUsedFiles = new Set<string>();
    for (const [otherId, info] of Object.entries(registry)) {
      if (otherId !== packId) {
        for (const f of info.files) otherUsedFiles.add(f);
      }
    }

    for (const fileUri of entry.files) {
      if (!otherUsedFiles.has(fileUri)) {
        await this.fs.remove(fileUri);
      }
    }
    delete registry[packId];
    await this.fs.writeJson(this.registryUri(), registry);
  }
}
