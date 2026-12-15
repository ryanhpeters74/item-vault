import { z } from 'zod';
import type { SqlExecutor } from '@/db/driver';
import { getSetting, setSetting } from '@/db/settingsRepo';
import { notBlank } from '@/schemas/common';
import { ANTHROPIC_BASE_URL, createAnthropicProvider, DEFAULT_MODEL } from './providers/anthropic';
import type { VisionProvider } from './VisionProvider';

/** Non-secret vision settings (the key is in secure store). */
export const VisionConfigSchema = z.strictObject({ model: notBlank });
export type VisionConfig = z.infer<typeof VisionConfigSchema>;

const VISION_CONFIG_KEY = 'vision.config';
export const DEFAULT_VISION_CONFIG: VisionConfig = { model: DEFAULT_MODEL };

export async function getVisionConfig(ex: SqlExecutor): Promise<VisionConfig> {
  return (await getSetting(ex, VISION_CONFIG_KEY, VisionConfigSchema)) ?? DEFAULT_VISION_CONFIG;
}

export function setVisionConfig(ex: SqlExecutor, config: VisionConfig): Promise<void> {
  return setSetting(ex, VISION_CONFIG_KEY, VisionConfigSchema, { model: config.model.trim() });
}

export interface RegistryDeps {
  getApiKey(): Promise<string | null>;
  fetch?: typeof fetch;
}

export function createVisionProvider(config: VisionConfig, deps: RegistryDeps): VisionProvider {
  return createAnthropicProvider(
    { baseUrl: ANTHROPIC_BASE_URL, model: config.model },
    { getSecret: deps.getApiKey, fetch: deps.fetch },
  );
}
