import { z } from 'zod';
import { access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execProcess } from '../../lib/exec.js';
import { filterConfigSchema } from '../../lib/catalog-filter.js';

export function registerSetupGetConfigSchema(server: McpServer): void {
  server.registerTool(
    'setup_get_config_schema',
    {
      title: 'Get Config Schema',
      description: `Get JSON schema of parameters available in db-connection.env template (name, section, type, default, description, required).

USE WHEN:
- Grounding configurable parameter names before writing or updating .env config: pass section (e.g. "database", "kafka", "redis", "date", "tenancy"), name, or requiredOnly=true to fetch only relevant keys
- The user asks what parameters are available ("parameter apa saja yang bisa di-set", "list config options for Kafka/Redis")

DO NOT USE FOR:
- Reading actual current config values -> use 'setup_read_env'
- Writing config -> use 'setup_write_env' or 'setup_update_env'
- Getting raw template text -> use 'setup_get_init_template'

NOTES:
- Pass section, sections, name, or requiredOnly=true to avoid loading all 75+ parameters at once.
- Requires @restforgejs/platform >= 2.3.1.`,
      inputSchema: {
        cwd: z
          .string()
          .min(1)
          .describe('Absolute path of the project folder (must have @restforgejs/platform installed in node_modules)'),
        section: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Case-insensitive substring match on parameter section (e.g. "database", "license", "server", "cors", "live sync", "redis", "kafka", "date", "tenancy", "cache", "job", "id generator").'
          ),
        sections: z
          .array(z.string().min(1))
          .min(1)
          .optional()
          .describe('Match multiple parameter sections in one call (case-insensitive substring).'),
        name: z
          .string()
          .min(1)
          .optional()
          .describe('Case-insensitive substring match on parameter name (e.g. "KAFKA_", "DB_", "TIMEZONE").'),
        requiredOnly: z
          .boolean()
          .optional()
          .describe('When true, return only required parameters (the 9 mandatory keys).'),
      },
      annotations: {
        title: 'Get Config Schema',
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ cwd, section, sections, name, requiredOnly }) => {
      const projectCwd = resolve(cwd);

      try {
        await access(join(projectCwd, 'node_modules', '@restforgejs', 'platform'));
      } catch {
        return {
          content: [
            {
              type: 'text',
              text: `Precondition not met: the RESTForge package is not installed in this project (${projectCwd}).

For the assistant:
- Suggest installing @restforgejs/platform first, then retry. Do not mention internal tool names.`,
            },
          ],
          isError: false,
        };
      }

      const result = await execProcess(
        'npx',
        ['restforge', 'config', 'schema'],
        {
          cwd: projectCwd,
          timeout: 15_000,
          env: { NODE_ENV: 'production' },
        }
      );

      if (!result.success) {
        return {
          content: [
            {
              type: 'text',
              text: `Failed to retrieve the configuration schema (exit ${result.exitCode}).\n\nstdout:\n${result.stdout}\n\nstderr:\n${result.stderr}`,
            },
          ],
          isError: true,
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(result.stdout);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [
            {
              type: 'text',
              text: `Failed to parse config schema JSON (${msg}).`,
            },
          ],
          isError: true,
        };
      }

      const root = (parsed ?? {}) as Record<string, unknown>;
      const filtered = filterConfigSchema(root, { section, sections, name, requiredOnly });
      const compactJson = JSON.stringify(filtered);

      return {
        content: [
          {
            type: 'text',
            text: `Configuration schema retrieved.

--- Schema (JSON) ---
${compactJson}
--- end Schema (JSON) ---

For the assistant:
- Use only parameter names from this schema; do not read offline config mirrors.
- Summarise in plain language rather than dumping JSON unless asked; do not mention internal tool names.`,
          },
        ],
      };
    }
  );
}
