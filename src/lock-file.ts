import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { homedir } from "node:os";
import type { LockFileContent, LockFileInfo } from "./types.js";

/**
 * Get the IDE directory path where lock files are stored
 */
function getIdeDirectory(): string {
  const configDir = process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude");
  return join(configDir, "ide");
}

/**
 * Parse a lock file and extract its contents
 */
function parseLockFile(filePath: string): LockFileInfo {
  const content = readFileSync(filePath, "utf-8");
  const parsed = JSON.parse(content) as LockFileContent;

  const filename = basename(filePath);
  const port = parseInt(filename.replace(".lock", ""), 10);

  if (isNaN(port)) {
    throw new Error(`Invalid lock file name: ${filename}`);
  }

  return {
    port,
    authToken: parsed.authToken,
    workspaceFolders: parsed.workspaceFolders ?? [],
    filePath,
  };
}

/**
 * Find all lock files in the IDE directory
 */
export function findAllLockFiles(): LockFileInfo[] {
  const ideDir = getIdeDirectory();

  if (!existsSync(ideDir)) {
    return [];
  }

  const files = readdirSync(ideDir).filter((f) => f.endsWith(".lock"));
  const lockFiles: LockFileInfo[] = [];

  for (const file of files) {
    const filePath = join(ideDir, file);
    try {
      lockFiles.push(parseLockFile(filePath));
    } catch {
      // Skip invalid lock files
      continue;
    }
  }

  return lockFiles;
}

/**
 * Find the most recently modified lock file
 */
export function findNewestLockFile(): LockFileInfo {
  const ideDir = getIdeDirectory();

  if (!existsSync(ideDir)) {
    throw new Error(`IDE directory not found: ${ideDir}`);
  }

  const files = readdirSync(ideDir).filter((f) => f.endsWith(".lock"));

  if (files.length === 0) {
    throw new Error(
      "No claudecode.nvim lock files found. Is ClaudeCodeStart running in Neovim?"
    );
  }

  let newestFile: string | null = null;
  let newestTime = 0;

  for (const file of files) {
    const filePath = join(ideDir, file);
    try {
      const stats = statSync(filePath);
      if (stats.mtimeMs > newestTime) {
        newestTime = stats.mtimeMs;
        newestFile = filePath;
      }
    } catch {
      continue;
    }
  }

  if (!newestFile) {
    throw new Error("No valid lock files found");
  }

  return parseLockFile(newestFile);
}

/**
 * Find a lock file by port number
 */
export function findLockFileByPort(port: number): LockFileInfo | null {
  const ideDir = getIdeDirectory();
  const filePath = join(ideDir, `${port}.lock`);

  if (!existsSync(filePath)) {
    return null;
  }

  try {
    return parseLockFile(filePath);
  } catch {
    return null;
  }
}
