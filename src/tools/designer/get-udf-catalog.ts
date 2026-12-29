import { z } from 'zod';
import { resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { execProcess } from '../../lib/exec.js';
import { UDF_SECTIONS, filterUdfCatalog } from '../../lib/catalog-filter.js';

export function registerDesignerGetUdfCatalog(server: McpServer): void {
  server.registerTool(
    'designer_get_udf_catalog',
    {
      title: 'Get UDF Catalog',
      description: `Get the authoritative JSON catalog of RESTForge Designer UDF rules (field types, editor modes, badge colors, id generation, navigation item types and depth, required appConfig fields, port range, number format, page/feature options, dashboard widgets, charts, and data sources), by running npx restforge-designer catalog. Comes from the designer's own validator, matching the installed version.

USE WHEN:
- Before composing or editing a UDF: pass section or sections (fields, navigation, app-config, dashboard, features, pages) for only the slice needed
- The user asks about UDF rules ("tipe field UDF apa yang valid", "struktur appConfig", "which dashboard widgets are available")
- 'designer_validate_payload' rejected a UDF and the allowed values are needed to fix it

DO NOT USE FOR:
- Validating a concrete UDF -> 'designer_validate_payload'
- One plugin's metadata or schema -> 'designer_inspect_plugin'
- Listing plugins -> 'designer_list_plugins'
- Backend RDF fieldValidation rules -> 'codegen_get_field_validation_catalog'

NOTES:
- Filter with section or sections (fields, navigation, app-config, dashboard, features, pages) to avoid loading unused slices.
- Read-only and needs no license.`,
      inputSchema: {
        cwd: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Working directory where the binary is run. Defaults to the process cwd when omitted.'
          ),
        section: z
          .enum([...UDF_SECTIONS, 'all'])
          .optional()
          .describe(
            'Single slice of the catalog to return: fields, navigation, app-config, dashboard, features, pages, or all.'
          ),
        sections: z
          .array(z.enum(UDF_SECTIONS))
          .min(1)
          .optional()
          .describe(
            'Multiple slices of the catalog to return in one call (e.g. ["fields", "features", "pages"]).'
          ),
      },
      annotations: {
        title: 'Get UDF Catalog',
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async ({ cwd, section, sections }) => {
      const resolvedCwd = cwd ? resolve(cwd) : process.cwd();

      const probe = await execProcess('npx', ['restforge-designer', '--version'], {
        cwd: resolvedCwd,
        timeout: 10_000,
      });
      if (!probe.success) {
        return {
          content: [
            {
              type: 'text',
              text: `Precondition not met: the RESTForge Designer command-line tool could not be run via npx (@restforgejs/platform may not be installed in ${resolvedCwd}).

For the assistant:
- Make sure @restforgejs/platform is installed in the project folder (e.g. via create-restforge-app), then retry. Do not mention internal tool names.`,
            },
          ],
          isError: false,
        };
      }

      const activeSections = [
        ...(section && section !== 'all' ? [section] : []),
        ...(sections ?? []),
      ];
      const uniqueSections = [...new Set(activeSections)];
      const singleCliSection =
        section === 'all' && (!sections || sections.length === 0)
          ? 'all'
          : uniqueSections.length === 1
            ? uniqueSections[0]
            : undefined;

      const args = ['catalog'];
      if (singleCliSection) args.push(`--section=${singleCliSection}`);

      const result = await execProcess('npx', ['restforge-designer', ...args], {
        cwd: resolvedCwd,
        timeout: 15_000,
      });

      const combinedOutput = `${result.stderr}\n${result.stdout}`.toLowerCase();
      if (!result.success && combinedOutput.includes('unrecognized subcommand')) {
        return {
          content: [
            {
              type: 'text',
              text: `Precondition not met: the installed RESTForge Designer (${probe.stdout.trim() || 'unknown'}) does not support the UDF catalog command yet. Suggest updating @restforgejs/platform.`,
            },
          ],
          isError: false,
        };
      }

      if (result.exitCode === -1) {
        return {
          content: [
            {
              type: 'text',
              text: `Getting the UDF catalog crashed or timed out.\n\nstderr:\n${result.stderr}`,
            },
          ],
          isError: true,
        };
      }

      if (!result.success) {
        return {
          content: [
            {
              type: 'text',
              text: `Getting the UDF catalog exited with code ${result.exitCode}.\n\nstdout:\n${result.stdout}\n\nstderr:\n${result.stderr}`,
            },
          ],
          isError: false,
        };
      }

      let compactJson = result.stdout.trim();
      let catalogVersion: string | number = 'unknown';
      let sectionsLabel: string = uniqueSections.length > 0 ? uniqueSections.join(', ') : 'all';
      try {
        const parsed = JSON.parse(result.stdout) as Record<string, unknown>;
        if (typeof parsed.udfCatalogVersion === 'number' || typeof parsed.udfCatalogVersion === 'string') {
          catalogVersion = parsed.udfCatalogVersion;
        }
        const filtered =
          uniqueSections.length > 1 ? filterUdfCatalog(parsed, { section, sections }) : parsed;
        if (uniqueSections.length === 0) {
          const keys = Object.keys(filtered).filter((k) => k !== 'udfCatalogVersion');
          if (keys.length > 0) sectionsLabel = keys.join(', ');
        }
        compactJson = JSON.stringify(filtered);
      } catch {
        // Relay raw stdout on parse failure.
      }

      return {
        content: [
          {
            type: 'text',
            text: `UDF catalog retrieved (designer ${probe.stdout.trim() || 'unknown'}, udfCatalogVersion: ${catalogVersion}, section(s): ${sectionsLabel}).

--- UDF Catalog (JSON) ---
${compactJson}
--- end UDF Catalog (JSON) ---

For the assistant:
- Restrict UDF field types, appConfig keys, navigation items/depth, features, and dashboard widgets/charts strictly to this catalog; do not read offline catalog mirrors.
- Match the user's language; summarise rather than dumping JSON; do not mention internal tool names.`,
          },
        ],
      };
    }
  );
}
