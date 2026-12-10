import type { Profile } from '../core/types.ts';
import { record, type JsonRpcProcess } from './rpc.ts';

const chatgptUrl = 'https://chatgpt.com/backend-api/';
const textFeatures = [
  'apps', 'plugins', 'hooks', 'shell_tool', 'shell_snapshot', 'unified_exec', 'multi_agent', 'multi_agent_v2',
  'memories', 'goals', 'skill_search', 'skill_mcp_dependency_install',
];

/** Use the same official credential store for an isolated profile on every operation. */
export function codexArgs(profile: Profile, login = false, workspaceBound = false, includedUsage = false, webSearch = false): string[] {
  const args = [...(profile.args ?? ['app-server', '--listen', 'stdio://'])];
  if (profile.env?.CODEX_HOME) args.push('-c', 'cli_auth_credentials_store="file"');
  if (login || includedUsage) args.push('-c', 'forced_login_method="chatgpt"');
  // The built-in provider selects the ChatGPT Responses endpoint from the
  // official login mode. Setting openai_base_url overrides that selection.
  if (includedUsage) args.push('-c', 'model_provider="openai"', '-c', `chatgpt_base_url="${chatgptUrl}"`, '-c', webSearch ? 'web_search="live"' : 'web_search="disabled"',
    ...textFeatures.flatMap(feature => ['-c', `features.${feature}=false`]));
  if (workspaceBound) args.push('-c', 'features.apps=false', '-c', 'features.plugins=false');
  return args;
}

/** Reject a fallback to an ambient credential store before inspecting or starting a turn. */
export async function confirmCodexProfile(
  rpc: JsonRpcProcess, initialized: unknown, directory: string | undefined, signal: AbortSignal, login = false, workspace?: string,
  includedUsage = false, webSearch = false,
): Promise<void> {
  if (!directory || record(initialized).codexHome !== directory) {
    throw new Error('Codex did not confirm the isolated account directory. Check the official CLI configuration.');
  }
  const effective = record(record(await rpc.request('config/read', { includeLayers: false, cwd: workspace }, { signal })).config);
  if (effective.cli_auth_credentials_store !== 'file' || ((login || includedUsage) && effective.forced_login_method !== 'chatgpt')) {
    throw new Error('Codex did not confirm the isolated file credential store for this account.');
  }
  if (includedUsage) {
    const features = record(effective.features);
    if (effective.model_provider !== 'openai' || effective.chatgpt_base_url !== chatgptUrl || effective.openai_base_url != null
      || (!webSearch && effective.web_search !== 'disabled') || Object.hasOwn(record(effective.model_providers), 'openai')
      || textFeatures.some(feature => features[feature] !== false)
      || Object.values(record(effective.mcp_servers)).some(server => record(server).enabled !== false)) {
      throw Object.assign(new Error('Codex non ha confermato il profilo ChatGPT testuale isolato sul coordinator.'), { code: 'NATIVE_WORKSPACE_SETUP' });
    }
    if (webSearch && effective.web_search !== 'live')
      throw Object.assign(new Error('Il profilo Codex non ha confermato la ricerca web live.'), {code:'WEB_SEARCH_UNSUPPORTED'});
  }
  if (workspace) {
    const features = record(effective.features);
    const activeMcp = Object.values(record(effective.mcp_servers)).some(server => record(server).enabled !== false);
    if (features.apps !== false || features.plugins !== false || activeMcp) {
      throw Object.assign(new Error('Codex did not confirm restricted workspace tools. Disable configured external MCP servers in the managed workspace profile.'), { code: 'NATIVE_WORKSPACE_SETUP' });
    }
  }
}
