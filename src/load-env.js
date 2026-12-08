import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 加载项目根目录的 .env 配置文件。
 * - 使用 Node 内置 process.loadEnvFile，零依赖。
 * - 文件不存在时静默跳过，未配置的用户依然开箱即用。
 * - 命令行已设置的环境变量优先级更高，便于临时覆盖。
 * - 以本文件位置定位项目根目录，从任意目录启动都能找到配置。
 */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = resolve(projectRoot, '.env');

if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}
