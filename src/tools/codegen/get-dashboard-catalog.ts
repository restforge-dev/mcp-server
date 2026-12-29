import { z } from 'zod';
import { access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execProcess } from '../../lib/exec.js';
import { DASHBOARD_SECTIONS, filterDashboardCatalog } from '../../lib/catalog-filter.js';

export function registerCodegenGetDashboardCatalog(server: McpServer): void {
  server.registerTool(
    'codegen_get_dashboard_catalog',
    {
      title: 'Get Dashboard Catalog',
      description: `Get the authoritative JSON catalog of the dashboard payload spec: payload shape and discriminator, widget structure with mutex \`query\`/\`queries\`, params contract and allowed types, scalar collapse rules, \`dash-\` naming prefix, URL pattern \`POST /api/{project}/{name}/dashboard\`, file references, and \`:paramName\` placeholders.

USE WHEN:
- The user asks about dashboard payload structure, widgets, params, \`query\` vs \`queries\`, scalar collapse, the \`dash-\` prefix, or placeholders ("bagaimana struktur payload dashboard", "kapan pakai query vs queries")
- Before authoring a dashboard payload by hand, or before validating or generating one
- The user is unsure whether the use case is a dashboard or a CRUD endpoint

DO NOT USE FOR:
- Validating a dashboard payload file -> 'codegen_validate_dashboard_payload'
- Generating a dashboard module -> 'codegen_create_dashboard'
- CRUD field validation rules -> 'codegen_get_field_validation_catalog'
- CRUD query spec (\`datatablesQuery\`, \`viewQuery\`, \`exportQuery\`, \`detailQuery\`) -> 'codegen_get_query_declarative_catalog'
- Frontend integration, SQL dialect adaptation, performance notes -> use documentationUrl in the response

NOTES:
- Pass section or sections (e.g. ["payloadShape", "widgetSpec", "paramSpec"]) when checking specific rules to save context.
- Discriminator: \`widgets\` array = dashboard (POST .../dashboard); \`tableName\` + \`fieldName\` + \`action\` = CRUD endpoint.`,
      inputSchema: {
        cwd: z
          .string()
          .min(1)
          .describe('Absolute path of the project folder (must contain node_modules/@restforgejs/platform)'),
        section: z
          .enum(DASHBOARD_SECTIONS)
          .optional()
          .describe('Filter to a single dashboard catalog section.'),
        sections: z
          .array(z.enum(DASHBOARD_SECTIONS))
          .min(1)
          .optional()
          .describe('Filter to multiple dashboard catalog sections in one call.'),
      },
      annotations: {
        title: 'Get Dashboard Catalog',
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ cwd, section, sections }) => {
      const projectCwd = resolve(cwd);

      try {
        await access(join(projectCwd, 'node_modules', '@restforgejs', 'platform'));
      } catch {
        return {
          content: [
            {
              type: 'text',
              text: `Precondition not met: the RESTForge package is not installed in this project.

Project path: ${projectCwd}
Expected location: node_modules/@restforgejs/platform

For the assistant:
- Suggest installing @restforgejs/platform first, then retry. Do not mention internal tool names.`,
            },
          ],
          isError: false,
        };
      }

      const result = await execProcess(
        'npx',
        ['restforge', 'catalog', 'dashboard'],
        {
          cwd: projectCwd,
          timeout: 15_000,
          env: { NODE_ENV: 'production' },
          stripFinalNewline: true,
        }
      );

      if (!result.success) {
        return {
          content: [
            {
              type: 'text',
              text: `Failed to retrieve the dashboard catalog.

Project path: ${projectCwd}
Command: ${result.command}
Exit code: ${result.exitCode}

--- CLI output ---
stdout:
${result.stdout}

stderr:
${result.stderr}
--- end CLI output ---

For the assistant:
- Relay that the dashboard catalog could not be retrieved (suggest checking the @restforgejs/platform version) without pasting raw CLI output or internal tool names.`,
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
              text: `Failed to parse dashboard catalog JSON (${msg}).`,
            },
          ],
          isError: true,
        };
      }

      const root = (parsed ?? {}) as Record<string, unknown>;
      const filtered = filterDashboardCatalog(root, { section, sections });
      const sourceLabel = typeof root.source === 'string' ? root.source : 'dashboard-catalog';
      const filterDesc =
        section || sections?.length
          ? [...(section ? [section] : []), ...(sections ?? [])].join(', ')
          : 'all';
      const compactJson = JSON.stringify(filtered);

      return {
        content: [
          {
            type: 'text',
            text: `Dashboard catalog retrieved (${sourceLabel}, section(s): ${filterDesc}).

--- Dashboard Catalog (JSON) ---
${compactJson}
--- end Dashboard Catalog (JSON) ---

For the assistant:
- Key rules: \`widgets\` (dashboard) and \`tableName\` (CRUD) are mutually exclusive; each widget declares either \`query\` (always \`{ items: [...] }\`) or \`queries\` (per-key scalar collapse); name must match \`^dash-[a-zA-Z0-9_-]+$\`; every \`:paramName\` in widget SQL must exist in top-level \`params\` (\`string|number|boolean|date\`).
- Next step when authoring: write payload/dash-<name>.json -> validate dashboard payload -> create dashboard.
- Match the user's language; summarise rather than dumping JSON; do not mention internal tool names.`,
          },
        ],
      };
    }
  );
}
