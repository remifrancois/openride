/**
 * PluginRegistry — holds the available device plugins. Community/Hardware-SDK
 * plugins can be registered at runtime.
 */

import type { DevicePlugin, PluginKind } from './types';
import { BUILTIN_PLUGINS } from './builtin';
import { debug } from '@/debug/logger';

export class PluginRegistry {
  private plugins = new Map<string, DevicePlugin>();

  register(plugin: DevicePlugin): void {
    this.plugins.set(plugin.id, plugin);
    debug.info('plugin', `Registered plugin: ${plugin.id} (${plugin.protocol})`);
  }

  unregister(id: string): void {
    this.plugins.delete(id);
  }

  get(id: string): DevicePlugin | undefined {
    return this.plugins.get(id);
  }

  all(): DevicePlugin[] {
    return Array.from(this.plugins.values());
  }

  byKind(kind: PluginKind): DevicePlugin[] {
    return this.all().filter((p) => p.kind === kind);
  }

  trainers(): DevicePlugin[] {
    return this.byKind('trainer');
  }

  sensors(): DevicePlugin[] {
    return this.all().filter((p) => p.kind !== 'trainer');
  }
}

export const pluginRegistry = new PluginRegistry();
for (const p of BUILTIN_PLUGINS) pluginRegistry.register(p);
